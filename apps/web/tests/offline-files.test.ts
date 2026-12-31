// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, Install › Storage: the offline caches measured by part, and clearing
// the offline downloads, or all data.
import { describe, expect, it } from 'vitest'
import {
  clearAllData,
  clearOfflineDownloads,
  offlineDownloadGroups,
  offlineDownloadsSize,
} from '../src/lib/offline-files'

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
  it('measures the offline caches in three groups: app and editors, templates pictures and fonts, and tool files', async () => {
    const store = storage({
      'gladoffice-shell-v9': {
        'https://gladoffice.test/index.html': new Response('x', {
          headers: { 'Content-Length': '1000' },
        }),
      },
      'gladoffice-assets-v9': {
        'https://gladoffice.test/assets/docs.js': new Response('x', {
          headers: { 'Content-Length': '300' },
        }),
      },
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
      'gladoffice-fonts': {
        'https://gladoffice.test/fonts/a.woff2': new Response('x', {
          headers: { 'Content-Length': '500' },
        }),
      },
      // not ours
      'other-cache': {
        'https://gladoffice.test/x': new Response('x', { headers: { 'Content-Length': '9' } }),
      },
    })
    const caches = store as unknown as CacheStorage
    expect(await offlineDownloadGroups(caches)).toEqual({
      app: 1300,
      content: 500,
      tools: 7_000_000 + 14 + 2_000_000 + 2_400_000,
    })
    // an empty part is 0, which the dialog leaves out
    expect(await offlineDownloadGroups(storage({}) as unknown as CacheStorage)).toEqual({
      app: 0,
      content: 0,
      tools: 0,
    })
    // without the Cache API, or where it cannot be read, there is no breakdown
    expect(await offlineDownloadGroups(undefined)).toBeUndefined()
    const broken = {
      keys: async () => {
        throw new Error('blocked')
      },
    } as unknown as CacheStorage
    expect(await offlineDownloadGroups(broken)).toBeUndefined()
    expect(await offlineDownloadsSize(broken)).toBe(0)
  })

  it("counts speech's, the shared runtime's and the separately downloaded models' caches as tool files and clears them", async () => {
    const sized = (bytes: number) =>
      new Response('x', { headers: { 'Content-Length': String(bytes) } })
    const store = storage({
      'gladoffice-tts': { 'https://gladoffice.test/tts/a/model.onnx.0.gz': sized(20_000_000) },
      'gladoffice-ort': { 'https://gladoffice.test/ort/b/ort-wasm-simd-threaded.wasm': sized(12) },
      'gladoffice-models': { 'https://gladoffice.test/models/c/stt/vad.onnx': sized(100) },
    })
    const caches = store as unknown as CacheStorage
    expect(await offlineDownloadGroups(caches)).toEqual({ app: 0, content: 0, tools: 20_000_112 })
    expect(await clearOfflineDownloads(caches)).toBe(20_000_112)
    expect(store.has('gladoffice-tts')).toBe(false)
    expect(store.has('gladoffice-ort')).toBe(false)
    expect(store.has('gladoffice-models')).toBe(false)
  })

  it("clearing offline downloads deletes every cache but the shell's and nothing else", async () => {
    const sized = (bytes: number) =>
      new Response('x', { headers: { 'Content-Length': String(bytes) } })
    const store = storage({
      'gladoffice-shell-v9': { 'https://gladoffice.test/index.html': sized(1000) },
      'gladoffice-assets-v9': { 'https://gladoffice.test/assets/docs.js': sized(300) },
      'gladoffice-convert': { 'https://gladoffice.test/convert/a.gz': sized(20) },
      'gladoffice-ocr': { 'https://gladoffice.test/pdf/tessdata/eng.gz': sized(4) },
      'gladoffice-cutout': { 'https://gladoffice.test/cutout/m.onnx': sized(5) },
      'gladoffice-templates': { 'https://gladoffice.test/templates/t.json': sized(6) },
      'gladoffice-fonts': { 'https://gladoffice.test/fonts/a.woff2': sized(7) },
      // not ours
      'other-cache': { 'https://gladoffice.test/x': sized(9) },
    })
    const caches = store as unknown as CacheStorage
    expect(await offlineDownloadsSize(caches)).toBe(300 + 20 + 4 + 5 + 6 + 7)
    expect(await clearOfflineDownloads(caches)).toBe(342)
    for (const name of [
      'gladoffice-assets-v9',
      'gladoffice-convert',
      'gladoffice-ocr',
      'gladoffice-cutout',
      'gladoffice-templates',
      'gladoffice-fonts',
    ])
      expect(store.has(name)).toBe(false)
    expect(store.has('gladoffice-shell-v9')).toBe(true)
    expect(store.has('other-cache')).toBe(true)
    expect(await offlineDownloadsSize(caches)).toBe(0)
    expect(await clearOfflineDownloads(undefined)).toBe(0)
  })

  it('clearing all data deletes every cache, database and storage of the origin and unregisters the worker', async () => {
    const store = storage({
      'gladoffice-shell-v9': {},
      'gladoffice-fonts': {},
      'other-cache': {},
    })
    const deleted: string[] = []
    const databases = {
      databases: async () => [{ name: 'gladoffice-browser-v1' }, { name: 'editor-db' }],
      deleteDatabase: (name: string) => {
        deleted.push(name)
        const request = {} as { onsuccess?: () => void }
        queueMicrotask(() => request.onsuccess?.())
        return request
      },
    }
    const local = new Map([['gladoffice.ui.theme', 'dark']])
    const session = new Map([['x', 'y']])
    const unregistered: string[] = []
    const worker = {
      getRegistrations: async () => [
        { unregister: async () => unregistered.push('a') },
        { unregister: async () => unregistered.push('b') },
      ],
    }
    await clearAllData({
      caches: store as unknown as CacheStorage,
      indexedDB: databases as unknown as IDBFactory,
      localStorage: { clear: () => local.clear() } as Storage,
      sessionStorage: { clear: () => session.clear() } as Storage,
      serviceWorker: worker as unknown as ServiceWorkerContainer,
    })
    expect(await store.keys()).toEqual([])
    expect(deleted.sort()).toEqual(['editor-db', 'gladoffice-browser-v1'])
    expect(local.size).toBe(0)
    expect(session.size).toBe(0)
    expect(unregistered).toEqual(['a', 'b'])

    // a browser without indexedDB.databases() still loses the shell's databases (its own and
    // the versions', docs/spec/version-history.md)
    const fallback: string[] = []
    await clearAllData({
      indexedDB: {
        deleteDatabase: (name: string) => {
          fallback.push(name)
          const request = {} as { onsuccess?: () => void }
          queueMicrotask(() => request.onsuccess?.())
          return request
        },
      } as unknown as IDBFactory,
    })
    expect(fallback).toEqual([
      'gladoffice-browser-v1',
      'gladoffice-versions-v1',
      'gladoffice-content-v1',
    ])
  })

  it('clearing all data reports a database it could not delete, after clearing the rest', async () => {
    const local = new Map([['k', 'v']])
    const failing = (fail: string) => ({
      deleteDatabase: (name: string) => {
        const request = {} as { onsuccess?: () => void; onerror?: () => void }
        queueMicrotask(() => (name === fail ? request.onerror?.() : request.onsuccess?.()))
        return request
      },
    })
    await expect(
      clearAllData({
        indexedDB: failing('gladoffice-versions-v1') as unknown as IDBFactory,
        localStorage: { clear: () => local.clear() } as Storage,
      }),
    ).rejects.toThrow('gladoffice-versions-v1')
    expect(local.size).toBe(0)
    // a list of databases the browser cannot give: the shell's own are still deleted, and
    // the failure is reported
    const deleted: string[] = []
    await expect(
      clearAllData({
        indexedDB: {
          databases: async () => {
            throw new Error('unavailable')
          },
          deleteDatabase: (name: string) => {
            deleted.push(name)
            const request = {} as { onsuccess?: () => void }
            queueMicrotask(() => request.onsuccess?.())
            return request
          },
        } as unknown as IDBFactory,
      }),
    ).rejects.toThrow('unavailable')
    expect(deleted).toEqual([
      'gladoffice-browser-v1',
      'gladoffice-versions-v1',
      'gladoffice-content-v1',
    ])
  })
})
