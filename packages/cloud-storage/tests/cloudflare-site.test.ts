// SPDX-License-Identifier: Apache-2.0
// Publishing a website to Cloudflare (docs/spec/publish-site.md, 2), against an API of our own.
import { beforeEach, expect, it } from 'vitest'
import { isSiteName } from '@gladoffice/platform/site-place'
import { zipSync } from 'fflate'
import { publishToCloudflare, type CloudflareOptions } from '../src/cloudflare-site'
import { PublishError, siteFiles } from '../src/site'
import { ACCOUNT, fakeCloudflare, TOKEN } from './fake-cloudflare'

let cloud: ReturnType<typeof fakeCloudflare>
let waited: number[]
beforeEach(() => {
  cloud = fakeCloudflare()
  waited = []
})

const site = (more: Record<string, string> = {}) =>
  new Map(
    Object.entries({
      'index.html': '<h1>Bakery – ü</h1>',
      'about.html': '<h1>About</h1>',
      'css/site.css': 'h1 { color: red }',
      'assets/a.webp': 'picture',
      ...more,
    }).map(([path, text]) => [path, new TextEncoder().encode(text)]),
  )
const publish = (options: Partial<CloudflareOptions> = {}) =>
  publishToCloudflare({
    files: site(),
    name: 'my-bakery',
    token: TOKEN,
    fetch: cloud.fetch,
    wait: async (seconds) => void waited.push(seconds),
    ...options,
  })
const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => undefined,
    (error: PublishError) => {
      expect(error).toBeInstanceOf(PublishError)
      expect(error.message).not.toContain(TOKEN)
      return error
    },
  )
const uploads = () => cloud.log.filter((line) => line.includes('assets/upload?'))
const own = { account: ACCOUNT, name: 'my-bakery' }

it('a site is published with every file at its path and type', async () => {
  const progress: [number, number][] = []
  const done = await publish({ onProgress: (...sent) => progress.push(sent) })
  expect(done).toEqual({
    ...own,
    address: 'https://my-bakery.bakery.workers.dev',
    files: 4,
    uploaded: 4,
  })
  expect(progress).toEqual([
    [0, 4],
    [2, 4],
    [4, 4],
  ])
  const page = cloud.visit('my-bakery', '/index.html')!
  expect(new TextDecoder().decode(Uint8Array.from(page.text, (c) => c.charCodeAt(0)))).toBe(
    '<h1>Bakery – ü</h1>',
  )
  expect(page.type).toMatch(/^text\/html; ?charset=utf-8$/)
  expect(cloud.visit('my-bakery', '/assets/a.webp')!.type).toBe('image/webp')
  expect(cloud.scripts.get('my-bakery')!.config).toEqual({
    html_handling: 'auto-trailing-slash',
    not_found_handling: 'none',
  })
  expect(cloud.log.join()).not.toContain(TOKEN)
})

it('publishing again sends only the changed files, to the same address', async () => {
  const first = await publish()
  const again = await publish({ published: own, files: site({ 'about.html': '<h1>New</h1>' }) })
  expect(again).toEqual({ ...first, uploaded: 1 })
  expect(cloud.visit('my-bakery', '/about.html')!.text).toBe('<h1>New</h1>')
  expect(cloud.visit('my-bakery', '/css/site.css')).toBeDefined()

  const before = uploads().length
  expect((await publish({ published: own })).uploaded).toBe(0)
  expect(uploads()).toHaveLength(before)
})

it('a file that is gone from the site is gone from the web, and 404.html is used', async () => {
  await publish({ files: site({ '404.html': 'Not here' }) })
  expect(cloud.scripts.get('my-bakery')!.config).toMatchObject({ not_found_handling: '404-page' })
  await publish({ published: own })
  expect(cloud.visit('my-bakery', '/404.html')).toBeUndefined()
})

it('a Worker this document did not publish is not written over without a word', async () => {
  await publish()
  const theirs = site({ 'index.html': 'other' })
  for (const published of [undefined, { ...own, name: 'x' }, { ...own, account: 'b'.repeat(32) }]) {
    expect((await failure(publish({ files: theirs, published })))?.reason).toBe('taken')
  }
  expect(cloud.visit('my-bakery', '/index.html')!.text).toContain('Bakery')
  await publish({ files: theirs, replace: true })
  expect(cloud.visit('my-bakery', '/index.html')!.text).toBe('other')
})

it('a document’s word alone does not write over a Worker GladOffice did not make', async () => {
  for (const tags of [null, ['shop']]) {
    cloud.scripts.set('my-bakery', { files: {}, config: {}, on: true, tags })
    const error = await failure(publish({ published: own }))
    expect([error?.reason, error?.placed]).toEqual(['taken', undefined])
    expect(cloud.log.filter((line) => !line.startsWith('GET '))).toEqual([])
  }
  expect((await publish({ published: own, replace: true })).uploaded).toBe(4)
  expect((await publish({ published: own })).uploaded).toBe(0)
})

it('the export’s notes for developers stay off the web', async () => {
  const done = await publish({ files: site({ 'README.md': '# Bakery, draft 3 for the bank' }) })
  expect(done).toMatchObject({ files: 4, uploaded: 4 })
  expect(cloud.visit('my-bakery', '/README.md')).toBeUndefined()
})

it('the account is the one named, the document’s, or the only one', async () => {
  const other = 'b'.repeat(32)
  cloud.accounts.push(other)
  expect((await failure(publish()))?.reason).toBe('accounts')
  expect((await publish({ account: other })).account).toBe(other)
  expect(cloud.log.filter((line) => line.startsWith('GET /accounts?'))).toHaveLength(1)
  expect((await publish({ published: own })).account).toBe(ACCOUNT)
  cloud.accounts.length = 0
  expect((await failure(publish()))?.reason).toBe('permission')
})

it('each refusal has its reason, and nothing is made', async () => {
  expect((await failure(publish({ token: 'wrong' })))?.reason).toBe('token')
  for (const [match, status, code, reason] of [
    [/scripts$/, 401, 10_000, 'token'],
    [/scripts$/, 403, 10_000, 'permission'],
    [/upload-session/, 403, 10_000, 'permission'],
    [/^GET \/accounts\?/, 400, 6003, 'token'],
    [/assets\/upload\?/, 401, 10_000, 'refused'],
    [/^PUT/, 400, 10_021, 'refused'],
  ] as const) {
    cloud.fail(match, { status, code })
    const error = await failure(publish())
    expect([String(match), error?.reason]).toEqual([String(match), reason])
    expect(error?.placed).toBeUndefined()
  }
  cloud.state.subdomain = undefined
  expect((await failure(publish()))?.reason).toBe('no-address')
  expect(cloud.scripts.size).toBe(0)
  expect(waited).toEqual([])
})

it('what cannot be published is refused before any request', async () => {
  const large = new Map([
    ['index.html', new Uint8Array(1)],
    ['assets/film.mp4', new Uint8Array((25 << 20) + 1)],
  ])
  expect(await failure(publish({ files: large }))).toMatchObject({
    reason: 'too-large',
    detail: 'assets/film.mp4',
  })
  const many = new Map(Array.from({ length: 20_000 }, (_, at) => [`${at}.txt`, new Uint8Array()]))
  many.set('index.html', new Uint8Array(1))
  expect((await failure(publish({ files: many })))?.reason).toBe('too-many')
  expect((await failure(publish({ files: new Map() })))?.reason).toBe('empty')
  expect((await failure(publish({ name: 'My site' })))?.reason).toBe('name')
  expect(cloud.log).toEqual([])
})

it('a site name is one label of an address', () => {
  for (const name of ['a', 'my-bakery', '2027', 'x'.repeat(63)]) expect(isSiteName(name)).toBe(true)
  for (const name of ['', '-a', 'a-', 'A', 'a_b', 'a.b', 'ü', '../x', 'x'.repeat(64)])
    expect(isSiteName(name), name).toBe(false)
})

it('a busy server is asked again a few times, a lost connection is not', async () => {
  cloud.fail(/assets\/upload\?/, { status: 503 }, 2)
  cloud.fail(/scripts$/, { status: 429 })
  await publish()
  expect(waited).toEqual([1, 1, 2])

  waited = []
  cloud.fail(/upload-session/, { status: 500 }, 4)
  expect((await failure(publish({ published: own })))?.reason).toBe('busy')
  expect(waited).toEqual([1, 2, 4])

  waited = []
  cloud.fail(/upload-session/, 'cut')
  expect((await failure(publish({ published: own })))?.reason).toBe('offline')
  expect(waited).toEqual([])
})

it('Cancel stops the requests', async () => {
  const stop = new AbortController()
  const error = await failure(
    publish({ signal: stop.signal, onProgress: (done) => done && stop.abort() }),
  )
  expect(error?.reason).toBe('cancelled')
  expect(uploads()).toHaveLength(1)
  expect(cloud.scripts.size).toBe(0)
})

it('a Worker that may have been made is this document’s after a failure', async () => {
  cloud.fail(/^PUT/, 'cut')
  expect((await failure(publish()))?.placed).toEqual(own)
  cloud.fail(/scripts\/my-bakery\/subdomain/, { status: 403 })
  expect(await failure(publish())).toMatchObject({ reason: 'permission', placed: own })
  // the next publish finds its own Worker and only opens it
  expect(await publish({ published: own })).toMatchObject({ uploaded: 0 })
  expect(cloud.visit('my-bakery', '/index.html')).toBeDefined()
})

it('the exported folder’s zip becomes the site’s files', async () => {
  const files = siteFiles(zipSync({ ...Object.fromEntries(site()), 'assets/': new Uint8Array() }))
  expect([...files.keys()]).toEqual(['index.html', 'about.html', 'css/site.css', 'assets/a.webp'])
  expect((await publish({ files })).files).toBe(4)
})
