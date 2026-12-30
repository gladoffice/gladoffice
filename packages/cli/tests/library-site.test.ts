// SPDX-License-Identifier: Apache-2.0
// The template and music libraries from our sites in an installation without them
// (docs/spec/ai.md, Outside agents, Libraries from our sites), against a local site.
import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { templateShardFile } from '@gladoffice/templates/shards'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installedLibraries } from '../src/api-version'
import { run, tempDir } from './helpers'

vi.mock('../src/resources', async (original) => ({
  ...(await original<typeof import('../src/resources')>()),
  templatesDir: () => null,
  pictureLibrary: () => null,
  musicLibraryDir: () => null,
}))

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)
const ID = 'jazz-night'
const picture = {
  id: 'pic',
  type: 'image',
  src: 'asset:band.png',
  x: 0,
  y: 0,
  width: 400,
  height: 300,
  rotation: 0,
  opacity: 1,
}
const template = {
  id: ID,
  name: 'Jazz Night',
  category: 'poster',
  width: 400,
  height: 600,
  pages: [{ id: 'p1', background: '#ffffff', elements: [picture] }],
}
const meta = {
  id: ID,
  name: 'Jazz Night',
  category: 'poster',
  width: 400,
  height: 600,
  palette: ['#ffffff'],
  tags: ['jazz', 'concert'],
  description: 'A concert poster',
  pageCount: 1,
}

let files: Record<string, string | Buffer>
let server: Server | undefined
let asked: string[]
let env: NodeJS.ProcessEnv

beforeEach(async () => {
  asked = []
  files = {
    '/catalog/poster.json': JSON.stringify([meta]),
    '/search/poster.json': '{}',
    [`/${templateShardFile(ID)}`]: JSON.stringify({ [ID]: template }),
    '/img/band.png': PNG,
  }
  server = createServer((req, res) => {
    const path = req.url!
    const etag = `"${path.length}"`
    const status = !files[path] ? 404 : req.headers['if-none-match'] === etag ? 304 : 200
    asked.push(`${status} ${path}`)
    res.writeHead(status, { etag })
    res.end(status === 200 ? files[path] : undefined)
  })
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done))
  env = {
    ...process.env,
    GLADOFFICE_AUDIT_LOG: 'off',
    GLADOFFICE_CACHE_DIR: tempDir(),
    GLADOFFICE_LIBRARY_SITE: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  }
  delete env.GLADOFFICE_MUSIC_LIBRARY
})

const close = () =>
  new Promise<void>((done) => {
    if (!server) return done()
    server.close(() => done())
    server.closeAllConnections()
    server = undefined
  })
afterEach(close)

const cli = (argv: string[], cwd: string, over: NodeJS.ProcessEnv = {}) =>
  run([...argv, '--json'], { cwd, env: { ...env, ...over } })

it('design search and create take a template and its pictures from the site', async () => {
  const dir = tempDir()
  const found = await cli(['design', 'search', 'jazz', '--category', 'poster'], dir)
  expect(found.code, found.stdout + found.stderr).toBe(0)
  expect(found.json().detail.hits.map((h: { id: string }) => h.id)).toEqual([ID])
  // a search asks for no picture and no other category
  expect(asked.filter((line) => /img|catalog\/(?!poster)/.test(line))).toEqual([])

  const made = await cli(['design', 'create', '--template', ID, '--out', 'a.glad'], dir)
  expect(made.code, made.stdout + made.stderr).toBe(0)
  expect(made.json().detail).not.toHaveProperty('missingAssets')
  expect(asked).toContain('200 /img/band.png')
})

it('a downloaded file is asked for again by its ETag, a picture is not, and both work offline', async () => {
  const dir = tempDir()
  const create = (out: string) => cli(['design', 'create', '--template', ID, '--out', out], dir)
  expect((await create('a.glad')).code).toBe(0)
  asked.length = 0
  expect((await create('b.glad')).code).toBe(0)
  expect(asked).toEqual([`304 /${templateShardFile(ID)}`])
  await close()
  const offline = await create('c.glad')
  expect(offline.code, offline.stdout).toBe(0)
  expect(offline.json().detail).not.toHaveProperty('missingAssets')
})

it('a picture the site lacks is reported, and a deleted template does not come back offline', async () => {
  const dir = tempDir()
  delete files['/img/band.png']
  await cli(['design', 'create', '--blank', '400x600', '--out', 'a.glad'], dir)
  const applied = await cli(['design', 'apply-template', 'a.glad', '--template', ID], dir)
  expect(applied.code, applied.stdout + applied.stderr).toBe(0)
  expect(applied.json().detail.missingAssets).toEqual(['band.png'])
  expect(JSON.stringify(applied.json().warnings)).toContain('images_missing')

  delete files[`/${templateShardFile(ID)}`]
  const create = () => cli(['design', 'create', '--template', ID, '--out', 'b.glad'], dir)
  expect((await create()).json()).toMatchObject({ code: 'file_not_found' })
  await close()
  expect((await create()).json()).toMatchObject({ code: 'unavailable' })
})

it('an unknown template id and an unreachable site say which', async () => {
  const dir = tempDir()
  const none = await cli(['design', 'create', '--template', 'no-such', '--out', 'a.glad'], dir)
  expect(none.json()).toMatchObject({ status: 'error', code: 'file_not_found', exit_code: 2 })
  await close()
  const off = await cli(['music', 'search', 'jazz'], dir)
  expect(off.json()).toMatchObject({
    code: 'unavailable',
    exit_code: 4,
    detail: { needs: 'library:music' },
  })
})

it("music search and open read the site's music folder", async () => {
  const dir = tempDir()
  const library = join(__dirname, '../../music-library/library')
  const at = (path: string) => readFileSync(join(library, path))
  const catalog = JSON.parse(at('catalog.json').toString('utf8')) as { pieces: { id: string }[] }
  const id = catalog.pieces[0]!.id
  files['/music/catalog.json'] = JSON.stringify({ ...catalog, shards: [] })
  files['/music/search.json'] = at('search.json')
  files[`/music/pieces/${id}.gladmusic`] = at(`pieces/${id}.gladmusic`)
  const found = await cli(['music', 'search', id], dir)
  expect(found.code, found.stdout + found.stderr).toBe(0)
  const opened = await cli(['music', 'open', id, '--out', 'a.gladmusic'], dir)
  expect(opened.code, opened.stdout + opened.stderr).toBe(0)

  // what is typed as a language is never sent, and a search without a hit reads each file once
  asked.length = 0
  const none = await cli(['music', 'search', '--mood', 'none', '--lang', 'en-x-jane-doe'], dir)
  expect(none.code, none.stdout).toBe(0)
  expect(asked.filter((line) => line.includes('jane'))).toEqual([])
  expect(asked.filter((line) => line.endsWith('/music/catalog.json'))).toHaveLength(1)
})

it('the libraries are offered without a request, and GLADOFFICE_LIBRARY_SITE=off turns them off', async () => {
  expect(installedLibraries(env)).toMatchObject({ templates: true, music: true, pictures: false })
  const off = { ...env, GLADOFFICE_LIBRARY_SITE: 'off' }
  expect(installedLibraries(off)).toMatchObject({ templates: false, music: false })
  // a music folder that is none is an error, not a download
  expect(installedLibraries({ ...env, GLADOFFICE_MUSIC_LIBRARY: '/none' }).music).toBe(false)
  const r = await cli(['design', 'search', 'jazz'], tempDir(), off)
  expect(r.json()).toMatchObject({ code: 'unavailable', detail: { needs: 'library:templates' } })
  expect(asked).toEqual([])
})
