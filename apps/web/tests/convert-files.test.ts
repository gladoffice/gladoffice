// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Deploying the converter: what the build writes to convert/.
import { createHash } from 'node:crypto'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it, afterAll } from 'vitest'
import { converterFolders, writeConverterFiles, type ConverterParts } from '../config/convert-files'

const tempDirs: string[] = []
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** a new folder in the OS temp dir, removed after this file's tests */
function tempDir(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

const runtime = resolve(__dirname, '../../../tools/lo-wasm/runtime')

/** Noise that gzip cannot shrink, so a piece's packed size is close to its own. */
function noise(length: number, seed: number): Buffer {
  const bytes = Buffer.alloc(length)
  let state = seed
  for (let i = 0; i < length; i++) {
    state = (state * 1103515245 + 12345) >>> 0
    bytes[i] = state >>> 24
  }
  return bytes
}

/** Emscripten's glue around the one global lookup embind's `val::global` makes. */
const GLUE =
  'var a=1;var emval_get_global=()=>globalThis;var __emval_get_global=name=>emval_get_global();'

/** A package as tools/lo-wasm/package.mjs writes it: one module, its wasm in two parts. */
function packageDir(root: string) {
  const source = join(root, 'convert')
  const folder = join(source, 'writer.0123456789ab')
  mkdirSync(join(folder, 'patches'), { recursive: true })
  const wasm = noise(2500, 1)
  const data = Buffer.concat([noise(700, 2), Buffer.alloc(900, 7)])
  writeFileSync(join(folder, 'soffice.0.aaaaaaaaaaaa.wasm'), wasm.subarray(0, 1500))
  writeFileSync(join(folder, 'soffice.1.bbbbbbbbbbbb.wasm'), wasm.subarray(1500))
  writeFileSync(
    join(folder, 'parts.json'),
    JSON.stringify({
      wasm: ['soffice.0.aaaaaaaaaaaa.wasm', 'soffice.1.bbbbbbbbbbbb.wasm'],
      bytes: 2500,
    }),
  )
  writeFileSync(join(folder, 'soffice.data'), data)
  writeFileSync(join(folder, 'soffice.js'), GLUE)
  for (const file of [
    'soffice.data.js.metadata',
    'convert.js',
    'runner.html',
    'runner.js',
    'LICENSE',
    'NOTICE',
    'SOURCE.txt',
    'patches/native-converter.patch',
  ])
    writeFileSync(join(folder, file), `package ${file}`)
  writeFileSync(
    join(source, 'manifest.json'),
    JSON.stringify({ modules: { writer: 'convert/writer.0123456789ab/' } }),
  )
  return { source, wasm, data }
}

describe('converter files in the build', () => {
  it("splits each module into packed pieces under 20 MiB that unpack to the package's wasm and data", () => {
    const root = tempDir('gladoffice-convert-')
    const { source, wasm, data } = packageDir(root)
    const out = join(root, 'dist', 'convert')
    expect(writeConverterFiles(source, out, runtime, 1000)).toEqual([
      'convert/writer.0123456789ab/',
    ])
    const folder = join(out, 'writer.0123456789ab')
    const parts = JSON.parse(readFileSync(join(folder, 'parts.json'), 'utf8')) as ConverterParts
    expect(parts.wasm).toHaveLength(3)
    expect(parts.data).toHaveLength(2)
    const unpack = (files: string[]) =>
      Buffer.concat(files.map((file) => gunzipSync(readFileSync(join(folder, file)))))
    expect(unpack(parts.wasm).equals(wasm)).toBe(true)
    expect(unpack(parts.data).equals(data)).toBe(true)
    let packed = 0
    for (const [kind, files] of [
      ['wasm', parts.wasm],
      ['data', parts.data],
    ] as const)
      files.forEach((file, n) => {
        // named by what it unpacks to, so an unchanged piece keeps its name
        const hash = createHash('sha256')
          .update(gunzipSync(readFileSync(join(folder, file))))
          .digest('hex')
          .slice(0, 12)
        expect(file).toBe(`${kind}.${n}.${hash}.gz`)
        packed += statSync(join(folder, file)).size
      })
    expect(parts.bytes).toBe(packed)
    // the data file packs well; the real pieces are 16 MiB, so under 20 MiB packed
    expect(statSync(join(folder, parts.data[1]!)).size).toBeLessThan(100)
  })

  it('a build without the converter writes a manifest that lists no modules', () => {
    for (const source of [undefined, '']) {
      const root = tempDir('gladoffice-convert-')
      const out = join(root, 'dist', 'convert')
      expect(writeConverterFiles(source, out, runtime)).toEqual([])
      expect(readdirSync(out)).toEqual(['manifest.json'])
      expect(JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'))).toEqual({ modules: {} })
    }
  })

  it("keeps the package's folders, licences and convert script and installs the repository's frame", () => {
    const root = tempDir('gladoffice-convert-')
    const { source } = packageDir(root)
    const out = join(root, 'dist', 'convert')
    writeConverterFiles(source, out, runtime, 1000)
    expect(readdirSync(out).sort()).toEqual(['manifest.json', 'writer.0123456789ab'])
    expect(JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'))).toEqual({
      modules: { writer: 'convert/writer.0123456789ab/' },
    })
    const folder = join(out, 'writer.0123456789ab')
    const files = readdirSync(folder)
    // the package's whole parts and data file are replaced by the pieces
    expect(files.filter((file) => /^soffice\.(?:\d+\.\w+\.wasm|data)$/.test(file))).toEqual([])
    for (const file of [
      'soffice.data.js.metadata',
      'convert.js',
      'LICENSE',
      'NOTICE',
      'SOURCE.txt',
    ])
      expect(readFileSync(join(folder, file), 'utf8')).toBe(`package ${file}`)
    expect(readdirSync(join(folder, 'patches'))).toEqual(['native-converter.patch'])
    for (const file of ['runner.html', 'runner.js'])
      expect(readFileSync(join(folder, file), 'utf8')).toBe(
        readFileSync(join(runtime, file), 'utf8'),
      )
    expect(converterFolders(source)).toEqual(['convert/writer.0123456789ab/'])
    expect(converterFolders(undefined)).toEqual([])
  })

  it("LibreOffice's glue looks up the page's address and no other global", () => {
    // the wasm imports embind's global lookup only to read location.href for its startup
    // script (desktop/source/app/initjsunoscripting.cxx); an exploited importer gets no
    // window, parent, storage or fetch through it (docs/spec/architecture.md, The converter)
    const root = tempDir('gladoffice-convert-')
    const { source } = packageDir(root)
    const out = join(root, 'dist', 'convert')
    writeConverterFiles(source, out, runtime, 1000)
    const glue = readFileSync(join(out, 'writer.0123456789ab', 'soffice.js'), 'utf8')
    expect(glue).not.toContain('=>globalThis')
    const location = { href: 'https://gladoffice.com/convert/w/runner.html' }
    const global = runInNewContext(`${glue};emval_get_global()`, {
      location,
      localStorage: { key: 'secret' },
    }) as Record<string, unknown>
    expect(JSON.parse(JSON.stringify(global))).toEqual({ location })
    // its threads may load convert.js beside it, and no other script (Trusted Types)
    const thread = { href: 'https://gladoffice.com/convert/w/soffice.js' }
    let rules: { createScriptURL(url: string): string | null } | undefined
    runInNewContext(glue, {
      location: thread,
      URL,
      importScripts: () => {},
      trustedTypes: { createPolicy: (_: string, given: typeof rules) => (rules = given) },
    })
    for (const url of ['./convert.js', 'https://gladoffice.com/convert/w/convert.js'])
      expect(rules!.createScriptURL(url)).toBe(url)
    for (const url of [
      'https://evil.example/convert.js',
      'other.js',
      'blob:https://gladoffice.com/1',
    ])
      expect(rules!.createScriptURL(url), url).toBeNull()
    // a rebuilt module whose glue changed is noticed, not shipped unchecked
    writeFileSync(join(source, 'writer.0123456789ab', 'soffice.js'), 'var other=1;')
    expect(() => writeConverterFiles(source, out, runtime, 1000)).toThrow(/emval_get_global/)
  })
})
