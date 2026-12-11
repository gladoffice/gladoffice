// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  OfflineStore,
  essential,
  offlineUrl,
  siteUrl,
  staleFiles,
  type OfflineList,
} from './offline'

const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const BODIES: Record<string, string> = {
  'https://font0.gladoffice.com/bangers/font.css': '@font-face{}',
  'https://img0.gladoffice.com/cat.webp': 'full picture',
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
const base = mkdtempSync(join(tmpdir(), 'gladoffice-offline-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

function store(name: string, bodies = BODIES) {
  const asked: string[] = []
  const fetcher = (async (url: string) => {
    asked.push(url)
    const body = bodies[url]
    return body === undefined ? new Response(null, { status: 404 }) : new Response(body)
  }) as typeof fetch
  return { asked, offline: new OfflineStore({ dir: join(base, name), list, fetcher }) }
}

describe('offline mode (docs/spec/desktop.md, Offline mode)', () => {
  it('a pinned URL maps to its file by content and an unpinned one goes to the network', () => {
    expect(offlineUrl(list, 'https://img0.gladoffice.com/cat.webp?v=1')).toBe(
      'gladoffice-offline://img0.gladoffice.com/cat.webp',
    )
    expect(siteUrl('gladoffice-offline://img0.gladoffice.com/cat.webp')).toBe(
      'https://img0.gladoffice.com/cat.webp',
    )
    expect(offlineUrl(list, 'https://img0.gladoffice.com/dog.webp')).toBeNull()
    expect(offlineUrl(list, 'https://example.com/cat.webp')).toBeNull()
    expect(offlineUrl(list, 'app://gladoffice/cat.webp')).toBeNull()
  })

  it('Essentials leaves out only full-size pictures', () => {
    expect(essential(list, 'https://img0.gladoffice.com/cat.webp')).toBe(false)
    expect(essential(list, 'https://img2.gladoffice.com/thumb/cat.webp')).toBe(true)
    expect(essential(list, 'https://font0.gladoffice.com/bangers/font.css')).toBe(true)
    expect(essential(list, 'https://tmpl0.gladoffice.com/svg/library/star.svg')).toBe(true)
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
    const tampered = { ...BODIES, 'https://img0.gladoffice.com/cat.webp': 'other picture' }
    const { offline } = store('tampered', tampered)
    const answer = await offline.serve(
      new Request('gladoffice-offline://img0.gladoffice.com/cat.webp'),
    )
    expect(answer.status).toBe(502)
    const result = await offline.download('everything')
    expect(result.failed).toBe(1)
    expect(readdirSync(join(base, 'tampered'))).not.toContain(sha('full picture'))
    expect(readdirSync(join(base, 'tampered')).filter((name) => name.endsWith('.part'))).toEqual([])
  })

  it('a download is streamed to disk and stops once it outgrows its pin', async () => {
    const endless = new ReadableStream<Uint8Array>({
      pull: (controller) => controller.enqueue(new Uint8Array(1 << 20)),
    })
    const fetcher = (async () => new Response(endless)) as typeof fetch
    const offline = new OfflineStore({ dir: join(base, 'endless'), list, fetcher })
    const answer = await offline.serve(
      new Request('gladoffice-offline://img0.gladoffice.com/cat.webp'),
    )
    expect(answer.status).toBe(502)
    expect(readdirSync(join(base, 'endless'))).toEqual([])
  })

  it('a download skips kept files and stops when paused', async () => {
    const { asked, offline } = store('download')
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
    expect(offline.status().everything).toEqual({ bytes: 35, kept: 35 })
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

  it('the no-network switch survives a restart', async () => {
    const { offline } = store('restart')
    await offline.setNoNetwork(true)
    const again = store('restart').offline
    await again.ready
    expect(again.noNetwork).toBe(true)
  })
})
