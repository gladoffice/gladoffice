// SPDX-License-Identifier: Apache-2.0
/**
 * The one-click cut-out's files in the web build (docs/spec/architecture.md, Heavy files
 * on use): the model and the onnxruntime-web runtime, copied into `cutout/<hash>/` (the
 * folder named by their content) with a `files.json` listing their sizes. A file above
 * the host's limit (Cloudflare Pages serves up to 25 MiB) is cut into pieces of 20 MiB,
 * `name.0.wasm`, `name.1.wasm`, …, which the worker joins. Never precached or bundled:
 * the page loads them on first use and the service worker keeps them.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { LIST_FILE, MODEL_FILE, pieceUrls, RUNTIMES, type FileSizes } from './src/protocol'

const PIECE_BYTES = 20 * 1024 * 1024
/** the URL path the files are served under */
export const CUTOUT_PATH = 'cutout'

/** each served file's source on disk */
function sources(): Record<string, string> {
  const runtime = dirname(createRequire(import.meta.url).resolve('onnxruntime-web'))
  const files: Record<string, string> = {
    [MODEL_FILE]: fileURLToPath(new URL(`./assets/${MODEL_FILE}`, import.meta.url)),
  }
  for (const { script, binary } of Object.values(RUNTIMES)) {
    files[script] = join(runtime, script)
    files[binary] = join(runtime, binary)
    // the script loads its WebAssembly glue from the same folder
    const glue = binary.replace(/\.wasm$/, '.mjs')
    files[glue] = join(runtime, glue)
  }
  return files
}

let folder = ''
/** `cutout/<hash>/`: the folder, named by the content of every file in it */
export function cutoutFolder(): string {
  if (folder) return folder
  const hash = createHash('sha256')
  for (const [name, path] of Object.entries(sources()).sort(([a], [b]) => a.localeCompare(b)))
    hash.update(name).update(readFileSync(path))
  return (folder = `${CUTOUT_PATH}/${hash.digest('hex').slice(0, 12)}/`)
}

/** every file to serve, by its name in the folder, pieces included, and the list itself */
function served(): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>()
  const sizes: FileSizes = {}
  for (const [name, path] of Object.entries(sources())) {
    const bytes = readFileSync(path)
    const pieces: Uint8Array[] = []
    for (let at = 0; at < bytes.length; at += PIECE_BYTES)
      pieces.push(bytes.subarray(at, at + PIECE_BYTES))
    sizes[name] = pieces.map((piece) => piece.length)
    pieceUrls('', name, sizes).forEach((piece, i) => out.set(piece, pieces[i]!))
  }
  out.set(LIST_FILE, new TextEncoder().encode(JSON.stringify(sizes)))
  return out
}

/** writes the files into `<outDir>/cutout/<hash>/`; returns how many */
export function writeCutoutFiles(outDir: string): number {
  const target = join(outDir, cutoutFolder())
  mkdirSync(target, { recursive: true })
  const files = served()
  for (const [name, bytes] of files) writeFileSync(join(target, name), bytes)
  return files.size
}

const TYPES: Record<string, string> = {
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
}

/** the dev server answers `/cutout/<any>/<file>` from the sources */
export function cutoutDevFiles(): Plugin {
  let files: Map<string, Uint8Array> | null = null
  return {
    name: 'gladoffice-cutout-files',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const match = new RegExp(`^/${CUTOUT_PATH}/[\\w-]+/([\\w.-]+)$`).exec(request.url ?? '')
        if (!match) return next()
        files ??= served()
        const bytes = files.get(match[1]!)
        if (!bytes) return next()
        response.setHeader(
          'Content-Type',
          TYPES[/\.\w+$/.exec(match[1]!)![0]] ?? 'application/octet-stream',
        )
        response.end(bytes)
      })
    },
  }
}
