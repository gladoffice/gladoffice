// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, Offline files: the converter and OCR caches, measured and removed.
import { describe, expect, it } from 'vitest'
import { offlineFilesSize, removeOfflineFiles } from '../src/lib/offline-files'

function storage(contents: Record<string, Record<string, Response>>) {
  const caches = new Map(Object.entries(contents))
  return {
    keys: async () => [...caches.keys()],
    open: async (name: string) => {
      const entries = caches.get(name) ?? {}
      return {
        keys: async () => Object.keys(entries).map((url) => new Request(url)),
        match: async (request: Request) => entries[request.url]?.clone(),
      }
    },
    delete: async (name: string) => caches.delete(name),
    has: (name: string) => caches.has(name),
  }
}

describe('offline files', () => {
  it('measures and removes the converter, OCR and cutout caches', async () => {
    const store = storage({
      'gladoffice-convert': {
        'https://gladoffice.test/convert/writer.a/wasm.0.b.gz': new Response('x', {
          headers: { 'Content-Length': '7000000' },
        }),
        // a stored response without a length counts its body
        'https://gladoffice.test/convert/manifest.json': new Response('{"modules":{}}'),
      },
      'gladoffice-ocr': {
        'https://gladoffice.test/pdf/tessdata/c/eng.traineddata.gz': new Response('x', {
          headers: { 'Content-Length': '2000000' },
        }),
      },
      'gladoffice-cutout': {
        'https://gladoffice.test/cutout/d/u2netp_fp16.onnx': new Response('x', {
          headers: { 'Content-Length': '2400000' },
        }),
      },
      // other caches are not ours to count or remove here
      'gladoffice-fonts': {
        'https://gladoffice.test/fonts/a.woff2': new Response('x', {
          headers: { 'Content-Length': '500' },
        }),
      },
    })
    const caches = store as unknown as CacheStorage
    expect(await offlineFilesSize(caches)).toBe(7_000_000 + 14 + 2_000_000 + 2_400_000)
    await removeOfflineFiles(caches)
    expect(store.has('gladoffice-convert')).toBe(false)
    expect(store.has('gladoffice-ocr')).toBe(false)
    expect(store.has('gladoffice-cutout')).toBe(false)
    expect(store.has('gladoffice-fonts')).toBe(true)
    expect(await offlineFilesSize(caches)).toBe(0)
    // without the Cache API there is nothing to show or remove
    expect(await offlineFilesSize(undefined)).toBe(0)
  })
})
