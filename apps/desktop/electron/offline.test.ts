// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { OfflineStore, offlineUrl, siteUrl } from './offline'
import { Pins, pinBytes, staleFiles, type OfflineList } from './offline-pins'

const sha = (text: string) => createHash('sha256').update(text).digest('hex')
/** larger than what Essentials keeps of the pictures themselves */
const FULL = 'full picture'.repeat(1100)
const BODIES: Record<string, string> = {
  'https://font0.gladoffice.com/bangers/font.css': '@font-face{}',
  'https://img0.gladoffice.com/cat.webp': FULL,
  'https://img2.gladoffice.com/thumb/cat.webp': 'thumb',
  'https://tmpl0.gladoffice.com/svg/library/star.svg': '<svg/>',
}
const list: OfflineList = {
  version: 1,
  pictures: ['https://img0.gladoffice.com', 'https://img2.gladoffice.com'],
  files: Object.fromEntries(
    Object.entries(BODIES).map(([url, body]) => [url, [body.length, sha(body)]]),
  ),
}
const pins = new Pins(pinBytes(list))
const essential = (key: string) => pins.essential(pins.find(key))
const base = mkdtempSync(join(tmpdir(), 'gladoffice-offline-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

function store(name: string, bodies = BODIES) {
  const asked: string[] = []
  const fetcher = (async (url: string) => {
    asked.push(url)
    const body = bodies[url]
    return body === undefined ? new Response(null, { status: 404 }) : new Response(body)
  }) as typeof fetch
  // the folder as the worker thread finds it at start
  const dir = join(base, name)
  const found = new Pins(pinBytes(list, existsSync(dir) ? readdirSync(dir) : []))
  return { asked, offline: new OfflineStore({ dir, list: found, fetcher }) }
}

describe('offline mode (docs/spec/desktop.md, Offline mode)', () => {
  it('a pinned URL maps to its file by content and an unpinned one goes to the network', () => {
    expect(offlineUrl(pins, 'https://img0.gladoffice.com/cat.webp?v=1')).toBe(
      'gladoffice-offline://img0.gladoffice.com/cat.webp',
    )
    expect(siteUrl('gladoffice-offline://img0.gladoffice.com/cat.webp')).toBe(
      'https://img0.gladoffice.com/cat.webp',
    )
    expect(offlineUrl(pins, 'https://img0.gladoffice.com/dog.webp')).toBeNull()
    expect(offlineUrl(pins, 'https://example.com/cat.webp')).toBeNull()
    expect(offlineUrl(pins, 'app://gladoffice/cat.webp')).toBeNull()
  })

  it('Essentials leaves out only full-size pictures', () => {
    expect(essential('https://img0.gladoffice.com/cat.webp')).toBe(false)
    expect(essential('https://img2.gladoffice.com/thumb/cat.webp')).toBe(true)
    expect(essential('https://font0.gladoffice.com/bangers/font.css')).toBe(true)
    expect(essential('https://tmpl0.gladoffice.com/svg/library/star.svg')).toBe(true)
  })

  it('a drawing and a picture as small as a thumbnail are in Essentials themselves', () => {
    const site = 'https://img0.gladoffice.com'
    const sizes = { 'leaf.svg': 90_000, 'dot.webp': 12_288, 'sea.webp': 12_289 }
    const files = Object.fromEntries(
      Object.entries(sizes).map(([name, size]) => [
        `${site}/${name}`,
        [size, sha(name)] as [number, string],
      ]),
    )
    const own = new Pins(pinBytes({ version: 1, pictures: [site], files }))
    const held = Object.keys(sizes).filter((name) => own.essential(own.find(`${site}/${name}`)))
    expect(held).toEqual(['leaf.svg', 'dot.webp'])
  })

  it('a file used once is kept and answered from disk with the sites headers', async () => {
    const { asked, offline } = store('kept')
    const url = 'gladoffice-offline://tmpl0.gladoffice.com/svg/library/star.svg'
    const first = await offline.serve(new Request(url))
    expect(await first.text()).toBe('<svg/>')
    expect(first.headers.get('Content-Type')).toMatch(/^image\/svg\+xml/)
    expect(first.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(first.headers.get('Cross-Origin-Resource-Policy')).toBe('cross-origin')
    await offline.serve(new Request(url))
    expect(asked).toHaveLength(1)
  })

  it('a tampered file is discarded and never kept', async () => {
    // as long as the pinned picture, so only the SHA-256 can refuse it
    const tampered = {
      ...BODIES,
      'https://img0.gladoffice.com/cat.webp': FULL.replace('full', 'fake'),
    }
    expect(tampered['https://img0.gladoffice.com/cat.webp'].length).toBe(
      list.files['https://img0.gladoffice.com/cat.webp']![0],
    )
    const { offline } = store('tampered', tampered)
    const answer = await offline.serve(
      new Request('gladoffice-offline://img0.gladoffice.com/cat.webp'),
    )
    expect(answer.status).toBe(502)
    const result = await offline.download('everything')
    expect(result.failed).toBe(1)
    expect(readdirSync(join(base, 'tampered'))).not.toContain(sha(FULL))
    expect(readdirSync(join(base, 'tampered'))).not.toContain(
      sha(tampered['https://img0.gladoffice.com/cat.webp']),
    )
    expect(readdirSync(join(base, 'tampered')).filter((name) => name.endsWith('.part'))).toEqual([])
  })

  it('a download is streamed to disk and stops once it outgrows its pin', async () => {
    const endless = new ReadableStream<Uint8Array>({
      pull: (controller) => controller.enqueue(new Uint8Array(1 << 20)),
    })
    const fetcher = (async () => new Response(endless)) as typeof fetch
    const offline = new OfflineStore({ dir: join(base, 'endless'), list: pins, fetcher })
    const answer = await offline.serve(
      new Request('gladoffice-offline://img0.gladoffice.com/cat.webp'),
    )
    expect(answer.status).toBe(502)
    expect(readdirSync(join(base, 'endless'))).toEqual([])
  })

  it('a download skips kept files and stops when paused', async () => {
    const { asked, offline } = store('download')
    await offline.ready
    expect(offline.status().essentials).toEqual({ bytes: 23, kept: 0 })
    const essentials = await offline.download('essentials')
    expect(essentials).toEqual({ done: 3, failed: 0, paused: false })
    expect(asked).not.toContain('https://img0.gladoffice.com/cat.webp')
    asked.length = 0
    const everything = offline.download('everything')
    offline.pause()
    expect((await everything).paused).toBe(true)
    await offline.download('everything')
    expect(asked).toEqual(['https://img0.gladoffice.com/cat.webp'])
    expect(offline.status().everything).toEqual({ bytes: 23 + FULL.length, kept: 23 + FULL.length })
    await offline.remove()
    expect(existsSync(join(base, 'download', sha('thumb')))).toBe(false)
  })

  it('files no longer pinned are stale', () => {
    expect(staleFiles(list, [sha('thumb'), 'a'.repeat(64), 'settings.json'])).toEqual([
      'a'.repeat(64),
    ])
  })

  it('without network a missing picture is answered with its kept thumbnail', async () => {
    const { asked, offline } = store('no-network')
    await offline.serve(new Request('gladoffice-offline://img2.gladoffice.com/thumb/cat.webp'))
    await offline.setNoNetwork(true)
    asked.length = 0
    const picture = await offline.serve(
      new Request('gladoffice-offline://img0.gladoffice.com/cat.webp'),
    )
    expect(await picture.text()).toBe('thumb')
    const font = await offline.serve(
      new Request('gladoffice-offline://font0.gladoffice.com/bangers/font.css'),
    )
    expect(font.status).toBe(503)
    expect(asked).toEqual([])
    await expect(offline.download('essentials')).rejects.toThrow(/offline/)
  })

  it('the offline thumbnails of img3 count in the sizes, and a list without that site works as before', async () => {
    const img3 = 'https://img3.gladoffice.com'
    const without: OfflineList = {
      version: 1,
      pictures: ['https://img0.gladoffice.com'],
      files: { 'https://img0.gladoffice.com/cat.webp': [FULL.length, sha(FULL)] },
    }
    const withSite: OfflineList = {
      ...without,
      pictures: [...without.pictures, img3],
      files: { ...without.files, [`${img3}/thumb/cat.webp`]: [5, sha('thumb')] },
    }
    const open = (name: string, files: OfflineList) =>
      new OfflineStore({
        dir: join(base, name),
        list: new Pins(pinBytes(files)),
        fetcher: (async () => new Response('thumb')) as typeof fetch,
      })
    const cat = () => new Request('gladoffice-offline://img0.gladoffice.com/cat.webp')

    const before = open('img3-without', without)
    await before.setNoNetwork(true)
    expect(before.status()).toMatchObject({
      essentials: { bytes: 0 },
      everything: { bytes: FULL.length },
    })
    expect((await before.serve(cat())).status).toBe(503)

    const after = open('img3-with', withSite)
    await after.download('essentials')
    await after.setNoNetwork(true)
    expect(after.status()).toMatchObject({
      essentials: { bytes: 5, kept: 5 },
      everything: { bytes: FULL.length + 5, kept: 5 },
    })
    expect(await (await after.serve(cat())).text()).toBe('thumb')
  })

  it('Remove offline copy deletes only files named by a SHA-256', async () => {
    const dir = join(base, 'remove')
    mkdirSync(dir)
    writeFileSync(join(dir, 'notes.txt'), 'mine')
    const { offline } = store('remove')
    await offline.download('essentials')
    await offline.remove()
    expect(readdirSync(dir)).toEqual(['notes.txt'])
  })

  it('a kept file cut short is fetched again', async () => {
    const dir = join(base, 'short')
    mkdirSync(dir)
    writeFileSync(join(dir, sha('<svg/>')), '<sv')
    const { asked, offline } = store('short')
    const url = 'gladoffice-offline://tmpl0.gladoffice.com/svg/library/star.svg'
    expect(await (await offline.serve(new Request(url))).text()).toBe('<svg/>')
    expect(asked).toEqual(['https://tmpl0.gladoffice.com/svg/library/star.svg'])
  })

  it('a download takes a kept file cut short again', async () => {
    const dir = join(base, 'short-download')
    mkdirSync(dir)
    writeFileSync(join(dir, sha('<svg/>')), '<sv')
    writeFileSync(join(dir, sha('thumb')), 'thumb')
    const { asked, offline } = store('short-download')
    // the size on Settings too, or Download would stay off as if nothing were missing
    await vi.waitFor(() => expect(offline.status().essentials.kept).toBe('thumb'.length))
    await offline.download('essentials')
    expect(asked.sort()).toEqual([
      'https://font0.gladoffice.com/bangers/font.css',
      'https://tmpl0.gladoffice.com/svg/library/star.svg',
    ])
    expect(readFileSync(join(dir, sha('<svg/>')), 'utf8')).toBe('<svg/>')
  })

  it('a request for a file a paused download was fetching still gets it', async () => {
    const asked: string[] = []
    const slow = 'https://img0.gladoffice.com/cat.webp'
    const fetcher = (async (url: string, init?: RequestInit) => {
      asked.push(url)
      if (url === slow && init?.signal)
        return new Promise<Response>((_, reject) =>
          init.signal!.addEventListener('abort', () => reject(new Error('aborted'))),
        )
      return new Response(BODIES[url])
    }) as typeof fetch
    const offline = new OfflineStore({ dir: join(base, 'paused'), list: pins, fetcher })
    const run = offline.download('everything')
    await vi.waitFor(() => expect(asked).toContain(slow))
    const answer = offline.serve(new Request('gladoffice-offline://img0.gladoffice.com/cat.webp'))
    offline.pause()
    expect((await run).paused).toBe(true)
    expect(await (await answer).text()).toBe(FULL)
  })

  it('a disk that fills up stops the download and says how much is missing', async () => {
    // ten files, one kept before the disk is full
    const files = Object.fromEntries(
      Array.from({ length: 10 }, (_, i) => [`https://tmpl0.gladoffice.com/${i}`, [1, sha(`${i}`)]]),
    ) as OfflineList['files']
    const asked: string[] = []
    const fetcher = (async (url: string) => {
      asked.push(url)
      if (url.endsWith('/0')) return new Response('0')
      await vi.waitFor(() => expect(offline.status().essentials.kept).toBe(1))
      throw Object.assign(new Error('write'), { code: 'EDQUOT' })
    }) as typeof fetch
    const offline = new OfflineStore({
      dir: join(base, 'full'),
      list: new Pins(pinBytes({ version: 1, pictures: [], files })),
      fetcher,
    })
    await expect(offline.download('essentials')).rejects.toThrow(/^no-space:9$/)
    // the six at once and the one after the kept file, not every file left
    expect(asked.length).toBeLessThanOrEqual(7)
    expect(offline.status()).toMatchObject({ running: null, failed: 0 })
  })

  it('the list is taken without blocking and the start waits only for the switch', async () => {
    const dir = join(base, 'late-list')
    mkdirSync(dir)
    writeFileSync(join(dir, 'settings.json'), '{"noNetwork":true}')
    let give!: (value: Pins) => void
    const late = new Promise<Pins>((resolve) => (give = resolve))
    const fetcher = (async () => new Response(null, { status: 404 })) as typeof fetch
    const offline = new OfflineStore({ dir, list: late, fetcher })
    await offline.switchRead
    expect(offline.noNetwork).toBe(true)
    expect(offline.status().essentials).toEqual({ bytes: 0, kept: 0 })
    give(pins)
    await offline.ready
    expect(offline.status().essentials).toEqual({ bytes: 23, kept: 0 })
  })

  it('the no-network switch survives a restart', async () => {
    const { offline } = store('restart')
    await offline.setNoNetwork(true)
    const again = store('restart').offline
    await again.ready
    expect(again.noNetwork).toBe(true)
  })
})
