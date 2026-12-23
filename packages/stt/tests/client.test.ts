// SPDX-License-Identifier: Apache-2.0
// The browser client's first use (docs/spec/stt.md, 3): what is still to download, on the web
// and in the apps, which download the models from our site too.
import { afterEach, expect, it, vi } from 'vitest'
import { listedName, neededFiles } from '../src/model'

const inApp = vi.hoisted(() => ({ value: false }))
vi.mock('@gladoffice/heavy-files/in-app', () => ({ filesInApp: () => inApp.value }))

const RUNTIME = 'ort-wasm-simd-threaded.wasm'
const page = 'https://gladoffice.test/'
const list = Object.fromEntries(
  neededFiles('base').map((name, i) => [
    listedName(name),
    [{ url: `models/${i}/${listedName(name)}`, size: 10, sha256: '' }],
  ]),
)

async function client(stored: string[], downloads: object = list, app = false) {
  inApp.value = app
  vi.resetModules()
  vi.stubGlobal('document', { baseURI: page })
  vi.stubGlobal('caches', {
    match: async (url: string) => (stored.includes(url) ? new Response() : undefined),
  })
  vi.stubGlobal('fetch', async (url: string) =>
    Response.json(url.endsWith('downloads.json') ? downloads : { [RUNTIME]: [3] }),
  )
  return (await import('../src/client')).transcriber
}
const models = Object.values(list).map(([piece]) => page + piece!.url)
const runtime = `${page}ort/dev/${RUNTIME}`

afterEach(() => vi.unstubAllGlobals())

it('the first use reports what is still to download until every piece is stored', async () => {
  expect(await (await client([])).availability()).toEqual({ state: 'download', bytes: 53 })
  const some = await client([...models.slice(1), runtime])
  expect(await some.availability()).toEqual({ state: 'download', bytes: 10 })
  const all = await client([...models, runtime])
  expect(await all.availability()).toEqual({ state: 'ready', bytes: 50 })
})

it('in the apps the models download from our site and the runtime is there', async () => {
  const app = await client([], list, true)
  expect(await app.availability()).toEqual({ state: 'download', bytes: 50 })
  expect(await (await client(models, list, true)).availability()).toMatchObject({ state: 'ready' })
})

it('a build that lists no model says so, and a list that cannot be fetched rejects', async () => {
  expect(await (await client([], {})).availability()).toEqual({ state: 'missing' })
  expect(await (await client([])).availability('small')).toEqual({ state: 'missing' })
  const offline = await client([])
  vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('Failed to fetch')))
  await expect(offline.availability()).rejects.toThrow('Failed to fetch')
})
