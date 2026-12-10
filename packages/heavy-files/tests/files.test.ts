// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Heavy files on use: a content-named folder of pieces.
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { afterAll, describe, expect, it } from 'vitest'
import { heavyFolder, ortFolder } from '../files'

const dir = mkdtempSync(join(tmpdir(), 'heavy-files-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('heavy file folders', () => {
  it('names the folder by its content and serves gzipped files with their list', () => {
    const file = join(dir, 'model.onnx')
    writeFileSync(file, 'weights'.repeat(100))
    const folder = heavyFolder('tts', () => ({ 'model.onnx': file }), { gzip: true })
    expect(folder.folder()).toMatch(/^tts\/[0-9a-f]{12}\/$/)
    const served = folder.served()
    expect(gunzipSync(served.get('model.onnx.gz')!).toString()).toBe('weights'.repeat(100))
    const list = JSON.parse(new TextDecoder().decode(served.get('files.json')))
    expect(list).toEqual({ 'model.onnx.gz': [served.get('model.onnx.gz')!.length] })
    const out = join(dir, 'out')
    expect(folder.write(out)).toBe(2)
    expect(readFileSync(join(out, folder.folder(), 'files.json'), 'utf8')).toContain(
      'model.onnx.gz',
    )
  })

  it('an app build leaves out the files it downloads; the folder keeps its name and list', () => {
    const small = join(dir, 'small.onnx')
    const large = join(dir, 'large.onnx')
    writeFileSync(small, 'small')
    writeFileSync(large, new Uint8Array(21 * 1024 * 1024))
    const folder = heavyFolder('cutout', () => ({ 'small.onnx': small, 'large.onnx': large }))
    const name = folder.folder()
    const out = join(dir, 'app')
    // the list, the small model; never the large one's two pieces
    expect(folder.write(out, ['large.onnx'])).toBe(2)
    expect(folder.folder()).toBe(name)
    expect(readdirSync(join(out, name)).sort()).toEqual(['files.json', 'small.onnx'])
    expect(readFileSync(join(out, name, 'files.json'), 'utf8')).toContain('large.onnx')
  })

  it('a folder with nothing to serve is empty and writes nothing', () => {
    const none = heavyFolder('tts', () => ({}))
    expect(none.folder()).toBe('')
    expect(none.write(join(dir, 'none'))).toBe(0)
  })

  it('serves one onnxruntime-web runtime, each build its script, glue and binary', () => {
    expect(ortFolder.folder()).toMatch(/^ort\/[0-9a-f]{12}\/$/)
    const list = JSON.parse(new TextDecoder().decode(ortFolder.served().get('files.json')))
    expect(Object.keys(list).sort()).toEqual([
      'ort-wasm-simd-threaded.asyncify.mjs',
      'ort-wasm-simd-threaded.asyncify.wasm',
      'ort-wasm-simd-threaded.mjs',
      'ort-wasm-simd-threaded.wasm',
      'ort.wasm.min.mjs',
      'ort.webgpu.min.mjs',
    ])
    // the WebGPU binary is above the host's file limit: in 20 MiB pieces
    expect(list['ort-wasm-simd-threaded.asyncify.wasm'].length).toBeGreaterThan(1)
  })
})
