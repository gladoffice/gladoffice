// SPDX-License-Identifier: Apache-2.0
/**
 * The office-format converter in the web build (docs/spec/architecture.md, Deploying the
 * converter): copies a package written by tools/lo-wasm/package.mjs into `convert/`,
 * with each module's wasm and data file cut into gzip-packed pieces of at most 20 MiB
 * (Cloudflare Pages serves files up to 25 MiB), each named by the content it unpacks to,
 * and this repository's converter frame (tools/lo-wasm/runtime), which reads them.
 */
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { constants, gzipSync } from 'node:zlib'

/** Unpacked bytes per piece: gzip adds a few bytes per 16 KiB at worst, far under 20 MiB. */
const PIECE_BYTES = 16 * 1024 * 1024

/** What a module's `parts.json` lists: packed pieces in order, and their packed total. */
export interface ConverterParts {
  wasm: string[]
  data: string[]
  bytes: number
}

interface Manifest {
  modules: Record<string, string>
}

/** The package's files a page never fetches as they are: the build writes them in pieces. */
const REPLACED = /^(?:soffice\.\d+\.[0-9a-f]+\.wasm|soffice\.wasm|soffice\.data|parts\.json)$/

/**
 * Writes the converter package at `source` to `outDir` (`dist/convert`); `runtime` is
 * the folder holding this repository's `runner.html` and `runner.js`. Returns the module
 * folders (as the manifest names them, `convert/<module>.<hash>/`). Without a package it
 * writes a manifest that lists no modules, so the editors' question is answered, not a 404.
 */
export function writeConverterFiles(
  source: string | undefined,
  outDir: string,
  runtime: string,
  pieceBytes = PIECE_BYTES,
): string[] {
  if (!source) {
    rmSync(outDir, { recursive: true, force: true })
    mkdirSync(outDir, { recursive: true })
    writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify({ modules: {} }, null, 2)}\n`)
    return []
  }
  const manifestPath = join(source, 'manifest.json')
  if (!existsSync(manifestPath))
    throw new Error(`GLADOFFICE_CONVERT_DIR has no manifest.json: ${source}`)
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })
  const folders: string[] = []
  for (const [name, path] of Object.entries(manifest.modules ?? {})) {
    const folder = path.replace(/^convert\//, '').replace(/\/$/, '')
    if (!/^[\w.-]+$/.test(folder)) throw new Error(`converter module ${name}: bad folder ${path}`)
    const from = join(source, folder)
    const to = join(outDir, folder)
    cpSync(from, to, {
      recursive: true,
      filter: (file) => {
        const base = file.slice(from.length + 1)
        return !/(?:^|[/\\])\.[^/\\]+$/.test(file) && !REPLACED.test(base)
      },
    })
    const parts: ConverterParts = { wasm: [], data: [], bytes: 0 }
    const write = (kind: 'wasm' | 'data', bytes: Buffer) => {
      for (let at = 0, n = 0; at < bytes.length; at += pieceBytes, n++) {
        const piece = bytes.subarray(at, at + pieceBytes)
        const hash = createHash('sha256').update(piece).digest('hex').slice(0, 12)
        const packed = gzipSync(piece, { level: constants.Z_BEST_COMPRESSION })
        const file = `${kind}.${n}.${hash}.gz`
        writeFileSync(join(to, file), packed)
        parts[kind].push(file)
        parts.bytes += packed.length
      }
    }
    narrowGlobal(join(to, 'soffice.js'))
    write('wasm', moduleWasm(from))
    write('data', readFileSync(join(from, 'soffice.data')))
    writeFileSync(join(to, 'parts.json'), `${JSON.stringify(parts)}\n`)
    for (const file of ['runner.html', 'runner.js']) cpSync(resolve(runtime, file), join(to, file))
    folders.push(`convert/${folder}/`)
  }
  writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  return folders
}

/** Emscripten's global for embind's `val::global`: the page itself, with its parent. */
const PAGE_GLOBAL = 'var emval_get_global=()=>globalThis;'

/**
 * The wasm imports embind's global lookup only to read `location.href` for its startup
 * script (desktop/source/app/initjsunoscripting.cxx). Dropping the import needs a rebuild of
 * LibreOffice, so until then the glue answers that lookup with the address alone: an
 * importer bug that takes over the wasm reaches no window, parent, storage or fetch through
 * it (docs/spec/architecture.md, The converter).
 */
function narrowGlobal(glue: string): void {
  const source = readFileSync(glue, 'utf8')
  if (source.split(PAGE_GLOBAL).length !== 2)
    throw new Error(`${glue}: emval_get_global is not the glue this build narrows`)
  writeFileSync(
    glue,
    THREAD_POLICY +
      source.replace(
        PAGE_GLOBAL,
        'var emval_get_global=()=>({location:{href:String(location.href)}});',
      ),
  )
}

/**
 * LibreOffice's threads run the same `soffice.js`, and its main one loads `convert.js` by a plain
 * address: a `default` Trusted Types policy in each thread lets that file through and nothing else
 * (docs/spec/architecture.md, Trusted Types; the page's own policy is runner.js's).
 */
const THREAD_POLICY =
  "if(typeof importScripts==='function')globalThis.trustedTypes?.createPolicy('default',{createScriptURL:(url)=>new URL(url,location.href).href===new URL('convert.js',location.href).href?url:null});\n"

/** A module's whole wasm: its parts joined (package.mjs splits it), or `soffice.wasm`. */
function moduleWasm(folder: string): Buffer {
  const listed = join(folder, 'parts.json')
  if (existsSync(listed)) {
    const { wasm } = JSON.parse(readFileSync(listed, 'utf8')) as { wasm: string[] }
    return Buffer.concat(wasm.map((file) => readFileSync(join(folder, file))))
  }
  return readFileSync(join(folder, 'soffice.wasm'))
}

/** The module folders a converter package lists (`convert/<module>.<hash>/`), or none. */
export function converterFolders(source: string | undefined): string[] {
  if (!source || !existsSync(join(source, 'manifest.json'))) return []
  const manifest = JSON.parse(readFileSync(join(source, 'manifest.json'), 'utf8')) as Manifest
  return Object.values(manifest.modules ?? {})
}
