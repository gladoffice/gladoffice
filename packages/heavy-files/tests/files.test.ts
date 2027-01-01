// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Heavy files on use: a content-named folder of pieces.
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { afterAll, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { heavyFolder, modelFiles, ortFolder } from '../files'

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

  it('a model downloaded on its own sits at a URL of its content, each piece with its size and SHA-256', () => {
    const large = join(dir, 'large.onnx')
    const bytes = new Uint8Array(21 * 1024 * 1024).fill(7)
    bytes.fill(8, 20 * 1024 * 1024)
    writeFileSync(large, bytes)
    const models = modelFiles(() => ({ 'large.onnx': large }))
    const sha = createHash('sha256').update(bytes).digest('hex')
    const list = models.list()['large.onnx']!
    expect(list.map((p) => p.url)).toEqual([
      `models/${sha.slice(0, 16)}/large.0.onnx`,
      `models/${sha.slice(0, 16)}/large.1.onnx`,
    ])
    expect(list.map((p) => p.size)).toEqual([20 * 1024 * 1024, 1024 * 1024])
    const shaOf = (part: Uint8Array) => createHash('sha256').update(part).digest('hex')
    expect(list.map((p) => p.sha256)).toEqual([
      shaOf(bytes.subarray(0, 20 * 1024 * 1024)),
      shaOf(bytes.subarray(20 * 1024 * 1024)),
    ])
    const out = join(dir, 'site')
    expect(models.write(out)).toBe(2)
    expect(readdirSync(join(out, 'models', sha.slice(0, 16))).sort()).toEqual([
      'large.0.onnx',
      'large.1.onnx',
    ])
    const dev = models.dev.served()
    for (const { url, sha256 } of list) {
      expect(shaOf(readFileSync(join(out, url)))).toBe(sha256)
      expect(shaOf(dev.get(url.split('/').pop()!)!)).toBe(sha256)
    }
    // the list goes into a folder of the build, which it names by its content too
    const folder = heavyFolder('cutout', () => ({}), {
      extra: () => ({ 'downloads.json': models.json() }),
    })
    expect(folder.folder()).toMatch(/^cutout\/[0-9a-f]{12}\/$/)
    expect(JSON.parse(new TextDecoder().decode(folder.served().get('downloads.json')))).toEqual(
      models.list(),
    )
  })

  it('the dev server answers a model by its name after the hash, folders included', () => {
    const [base, small] = ['base', 'small'].map((name) => {
      writeFileSync(join(dir, name), name)
      return join(dir, name)
    })
    const models = modelFiles(() => ({ 'stt/base/a.onnx': base!, 'stt/small/a.onnx': small! }))
    const served = models.dev.served()
    expect(String(served.get('stt/base/a.onnx'))).toBe('base')
    expect(String(served.get('stt/small/a.onnx'))).toBe('small')
    expect(served.get('stt/a.onnx')).toBeUndefined()
  })

  it("the models' bytes are read when they are written, not kept from the list on", () => {
    const file = join(dir, 'kept.onnx')
    writeFileSync(file, 'first')
    const models = modelFiles(() => ({ 'kept.onnx': file }))
    const { url } = models.list()['kept.onnx']![0]!
    writeFileSync(file, 'again')
    models.write(join(dir, 'kept'))
    expect(readFileSync(join(dir, 'kept', url), 'utf8')).toBe('again')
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
