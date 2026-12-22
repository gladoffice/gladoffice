// SPDX-License-Identifier: Apache-2.0
// Template pictures and hosted fonts live in release packs pinned by packs.json
// (docs/spec/architecture.md, Large files outside git).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  createReadStream,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import fs from 'node:fs'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { syncBuiltinESMExports } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import test, { afterEach, describe, mock } from 'node:test'
import { copyFileUnshared, unshare, writeFileUnshared } from '../packs/unshared.mjs'
import {
  fetchPacks,
  formatLock,
  groupOf,
  groupsOption,
  managedOnDisk,
  pack,
  placeFile,
  planPacks,
  prune,
  readLock,
  rebuildPack,
  status,
  OPTIONAL_GROUPS,
  storePath,
  userCacheDir,
  writeLock,
} from '../packs/packs-lib.mjs'

const dirs = []
afterEach(() => {
  mock.restoreAll()
  syncBuiltinESMExports()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function temp() {
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-packs-'))
  dirs.push(dir)
  return dir
}

// by its name in its own folder: the GNU tar of Git for Windows reads `D:\…` as a remote host
const tarOf = (flags, tar, ...names) =>
  spawnSync('tar', [flags, basename(tar), ...names], { cwd: dirname(tar), encoding: 'utf8' })

const IMG = 'packages/templates/assets/img/'
const SRC = 'packages/templates/assets/src/'
const FONTS = 'packages/fonts/hosted/marsh/'

/** a repository tree with files of every group, and files git keeps */
function tree(files) {
  const root = temp()
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true })
    writeFileSync(join(root, rel), body)
  }
  return root
}

const FILES = {
  [`${IMG}marsh.webp`]: 'marsh bytes '.repeat(100),
  [`${IMG}kiln.webp`]: 'kiln',
  [`${IMG}thumb/kiln.webp`]: 'small kiln',
  [`${FONTS}marsh-latin.woff2`]: 'font slice',
  [`${FONTS}faces.json`]: '[]',
  // never published, and kept in git: not packed
  [`${SRC}marsh.png`]: 'original '.repeat(300),
  'apps/docs/src/renderer/fonts/Mono.ttf': 'ttf',
  'node_modules/pkg/dep.woff2': 'a dependency',
}

describe('packing', () => {
  test('packs live in the releases of gladoffice/assets, so the app repository lists only app releases', () => {
    const checkout = resolve(import.meta.dirname, '../..')
    assert.equal(readLock(checkout).repo, 'gladoffice/assets')
    assert.equal(readLock(temp()).repo, 'gladoffice/assets')
  })

  test('pins every file of the picture and hosted-font folders, nothing else', () => {
    const root = tree(FILES)
    assert.deepEqual(managedOnDisk(root), [
      `${FONTS}faces.json`,
      `${FONTS}marsh-latin.woff2`,
      `${IMG}kiln.webp`,
      `${IMG}marsh.webp`,
      `${IMG}thumb/kiln.webp`,
    ])
    assert.equal(groupOf(`${IMG}logo.svg`), 'img')
    assert.equal(groupOf(`${SRC}marsh.png`), null)
    assert.equal(groupOf('apps/docs/src/renderer/fonts/Mono.ttf'), null)
    assert.equal(groupOf('packages/model-library/files/models/kenney-a.glb'), 'models')
    assert.equal(groupOf('packages/model-library/catalogue.json'), null)
    assert.equal(groupOf('apps/svg/library/bundles/objects--flat-cut.json'), 'svg-library')
    assert.equal(groupOf('apps/svg/samples/files/a.svg'), null)
    assert.equal(groupOf('packages/templates/assets/motion/video-a.mp4'), 'motion')
    assert.equal(
      groupOf('packages/music-library/library/scores/classical-bach-air.mxl'),
      'music-scores',
    )
    assert.equal(groupOf('packages/music-library/library/pieces/lofi-01.gladmusic'), null)
    assert.equal(groupOf('packages/geo/files/countries.json'), 'geo')
    assert.equal(groupOf('packages/fonts/dict/en-us-10-2.bdic'), 'dict')
    assert.equal(groupOf('packages/fonts/hosted/manifest.json'), 'fonts')
    const lock = readLock(root)
    const made = pack(root, lock, { outDir: temp(), tag: 'assets-20261018' })
    assert.deepEqual(made, ['img-20261018-01.tar', 'fonts-20261018-01.tar'])
    assert.equal(lock.files[`${IMG}kiln.webp`][2], 'img-20261018-01.tar')
    assert.equal(lock.files[`${FONTS}faces.json`][2], 'fonts-20261018-01.tar')
    assert.equal(lock.packs['img-20261018-01.tar'].tag, 'assets-20261018')
  })

  test('packs and restores names longer than a tar name field', async () => {
    const long = `${IMG}${'a-very-long-picture-name-'.repeat(3)}.webp`
    const root = tree({ [long]: 'long' })
    const lock = readLock(root)
    const release = temp()
    pack(root, lock, { outDir: release, tag: 'assets-1' })
    const tar = join(release, 'assets-1', 'img-1-01.tar')
    assert.equal(tarOf('-tf', tar).stdout.trim(), long)
    const clone = tree({})
    assert.equal((await fetchPacks(clone, lock, { source: release, cacheDir: temp() })).files, 1)
    assert.equal(readFileSync(join(clone, long), 'utf8'), 'long')
  })

  test('writes the same pack bytes every time, readable by tar', () => {
    const root = tree(FILES)
    const a = readLock(root)
    const b = readLock(root)
    const out = temp()
    pack(root, a, { outDir: out, tag: 'assets-1' })
    pack(root, b, { outDir: temp(), tag: 'assets-1' })
    assert.deepEqual(a.packs, b.packs)
    const tar = join(out, 'assets-1', 'img-1-01.tar')
    const listed = tarOf('-tf', tar)
    assert.deepEqual(listed.stdout.trim().split('\n'), [
      `${IMG}kiln.webp`,
      `${IMG}marsh.webp`,
      `${IMG}thumb/kiln.webp`,
    ])
    const body = tarOf('-xOf', tar, `${IMG}marsh.webp`)
    assert.equal(body.stdout, FILES[`${IMG}marsh.webp`])
  })

  test('packs only new and changed files into a new release', () => {
    const root = tree(FILES)
    const lock = readLock(root)
    const out = temp()
    pack(root, lock, { outDir: out, tag: 'assets-1' })
    assert.deepEqual(pack(root, lock, { outDir: out, tag: 'assets-2' }), [])
    writeFileSync(join(root, `${IMG}kiln.webp`), 'kiln, regenerated')
    writeFileSync(join(root, `${IMG}tide.webp`), 'tide')
    assert.deepEqual(status(root, lock), {
      unpacked: [`${IMG}tide.webp`],
      changed: [`${IMG}kiln.webp`],
      missing: [],
      optionalMissing: [],
    })
    assert.throws(() => pack(root, lock, { outDir: out, tag: 'assets-1' }), /already/)
    assert.deepEqual(pack(root, lock, { outDir: out, tag: 'assets-2' }), ['img-2-01.tar'])
    assert.equal(lock.files[`${IMG}kiln.webp`][2], 'img-2-01.tar')
    assert.equal(lock.files[`${IMG}marsh.webp`][2], 'img-1-01.tar')
  })

  test('splits a group into packs under the size limit, in name order', () => {
    // each entry costs a header block and two data blocks; the end marker two blocks
    const runs = planPacks(
      [
        { name: 'a', size: 1000 },
        { name: 'b', size: 1000 },
        { name: 'c', size: 1000 },
      ],
      5000,
    )
    assert.deepEqual(
      runs.map((run) => run.map((e) => e.name)),
      [['a', 'b'], ['c']],
    )
  })

  test('rebuilds a pack lost before upload, byte for byte', () => {
    const root = tree(FILES)
    const lock = readLock(root)
    const out = temp()
    pack(root, lock, { outDir: out, tag: 'assets-1' })
    const original = readFileSync(join(out, 'assets-1', 'fonts-1-01.tar'))
    rmSync(join(out, 'assets-1'), { recursive: true })
    const again = rebuildPack(root, lock, 'fonts-1-01.tar', out)
    assert.ok(readFileSync(again).equals(original))
    // a file repacked since then: the old pack cannot be rebuilt
    writeFileSync(join(root, `${IMG}kiln.webp`), 'kiln, regenerated')
    pack(root, lock, { outDir: out, tag: 'assets-2' })
    assert.throws(() => rebuildPack(root, lock, 'img-1-01.tar', out), /no longer pinned/)
  })

  test('round-trips the lock file, one entry per line', () => {
    const root = tree(FILES)
    const lock = readLock(root)
    pack(root, lock, { outDir: temp(), tag: 'assets-1' })
    writeLock(root, lock)
    const text = readFileSync(join(root, 'packs.json'), 'utf8')
    assert.deepEqual(JSON.parse(text), lock)
    assert.equal(text, formatLock(lock))
    assert.equal(text.split('\n').filter((line) => line.includes(IMG)).length, 3)
  })

  test('unpins only the named files deleted on purpose', () => {
    const root = tree(FILES)
    const lock = readLock(root)
    pack(root, lock, { outDir: temp(), tag: 'assets-1' })
    rmSync(join(root, `${FONTS}marsh-latin.woff2`))
    rmSync(join(root, `${FONTS}faces.json`))
    rmSync(join(root, `${IMG}kiln.webp`))
    assert.throws(() => prune(root, lock, [`${IMG}marsh.webp`]), /still on disk/)
    const fonts = [`${FONTS}faces.json`, `${FONTS}marsh-latin.woff2`]
    assert.deepEqual(prune(root, lock, fonts), { files: fonts, unusedPacks: ['fonts-1-01.tar'] })
    assert.equal(lock.files[`${FONTS}faces.json`], undefined)
    // a file only absent (not fetched, or deleted by accident) keeps its pin
    assert.ok(lock.files[`${IMG}kiln.webp`])
  })
})

describe('fetching', () => {
  /** packs FILES, then returns a fresh clone: packs.json and what git keeps */
  function packedClone() {
    const root = tree(FILES)
    const lock = readLock(root)
    const release = temp()
    pack(root, lock, { outDir: release, tag: 'assets-1' })
    const clone = tree({ 'apps/docs/src/renderer/fonts/Mono.ttf': 'ttf' })
    writeLock(clone, lock)
    return { clone, lock: readLock(clone), release }
  }

  test('restores pictures and fonts from a release directory', async () => {
    const { clone, lock, release } = packedClone()
    const cacheDir = temp()
    assert.deepEqual(status(clone, lock).missing.length, 5)
    assert.deepEqual(await fetchPacks(clone, lock, { source: release, cacheDir }), {
      packs: 2,
      files: 5,
      unpublished: [],
    })
    assert.equal(readFileSync(join(clone, `${IMG}marsh.webp`), 'utf8'), FILES[`${IMG}marsh.webp`])
    assert.equal(readFileSync(join(clone, `${FONTS}faces.json`), 'utf8'), '[]')
    assert.deepEqual(status(clone, lock), {
      unpacked: [],
      changed: [],
      missing: [],
      optionalMissing: [],
    })
    // nothing left to fetch: no pack is read
    rmSync(release, { recursive: true })
    assert.deepEqual(await fetchPacks(clone, lock, { source: release, cacheDir }), {
      packs: 0,
      files: 0,
      unpublished: [],
    })
  })

  test('a pack not published yet is left out in one line, and fetched alone from a local copy', async () => {
    const MODELS = 'packages/model-library/files/'
    const root = tree({
      ...FILES,
      [`${MODELS}models/a.glb`]: 'glb',
      [`${MODELS}thumbs/a.webp`]: 'w',
    })
    const lock = readLock(root)
    const release = temp()
    assert.deepEqual(pack(root, lock, { outDir: release, tag: 'assets-1' }), [
      'img-1-01.tar',
      'fonts-1-01.tar',
      'models-1-01.tar',
    ])
    // the groups the push tier's web build fetches (web.yml) leave the list once published
    assert.deepEqual(OPTIONAL_GROUPS, [
      'models',
      'tts',
      'colorize',
      'denoise',
      'motion',
      'music-scores',
      'geo',
      'dict',
    ])
    const clone = tree({})
    writeLock(clone, lock)
    // the models pack is missing at the source: pictures and fonts come, models wait
    const published = temp()
    mkdirSync(join(published, 'assets-1'), { recursive: true })
    for (const name of ['img-1-01.tar', 'fonts-1-01.tar'])
      copyFileSync(join(release, 'assets-1', name), join(published, 'assets-1', name))
    const lines = []
    const got = await fetchPacks(clone, lock, {
      source: published,
      cacheDir: temp(),
      log: (line) => lines.push(line),
    })
    assert.deepEqual(got, { packs: 2, files: 5, unpublished: ['models-1-01.tar'] })
    assert.ok(lines.some((line) => /models-1-01\.tar: not published yet.*--from/.test(line)))
    const left = status(clone, lock, { hash: false })
    assert.deepEqual(left.missing, [])
    assert.deepEqual(left.optionalMissing, [`${MODELS}models/a.glb`, `${MODELS}thumbs/a.webp`])
    // a checkout without the pictures fetches the models alone from a folder that has only them
    const sparse = tree({})
    writeLock(sparse, lock)
    const only = temp()
    mkdirSync(join(only, 'assets-1'), { recursive: true })
    copyFileSync(
      join(release, 'assets-1', 'models-1-01.tar'),
      join(only, 'assets-1', 'models-1-01.tar'),
    )
    const models = await fetchPacks(sparse, lock, {
      source: only,
      groups: ['models'],
      cacheDir: temp(),
    })
    assert.deepEqual(models, { packs: 1, files: 2, unpublished: [] })
    assert.equal(readFileSync(join(sparse, `${MODELS}models/a.glb`), 'utf8'), 'glb')

    // a published optional pack that fails to arrive is an error, never "not published yet":
    // a release build would ship without its feature
    const broken = temp()
    mkdirSync(join(broken, 'assets-1'), { recursive: true })
    for (const name of ['img-1-01.tar', 'fonts-1-01.tar'])
      copyFileSync(join(release, 'assets-1', name), join(broken, 'assets-1', name))
    writeFileSync(join(broken, 'assets-1', 'models-1-01.tar'), 'cut short')
    const again = tree({})
    writeLock(again, lock)
    await assert.rejects(
      fetchPacks(again, lock, { source: broken, cacheDir: temp() }),
      /models-1-01\.tar does not match packs\.json/,
    )
  })

  test('over HTTP only a 404 means not published yet; a server error or a dropped download fails', async () => {
    const MODELS = 'packages/model-library/files/'
    const root = tree({ ...FILES, [`${MODELS}models/a.glb`]: 'glb' })
    const lock = readLock(root)
    const release = temp()
    pack(root, lock, { outDir: release, tag: 'assets-1' })
    const serve = (models) =>
      createServer((request, response) => {
        const name = request.url.split('/').at(-1)
        if (name === 'models-1-01.tar') {
          response.writeHead(models)
          return response.end()
        }
        response.end(readFileSync(join(release, 'assets-1', name)))
      })
    for (const [status, unpublished] of [
      [404, true],
      [503, false],
    ]) {
      const server = serve(status).listen(0, '127.0.0.1')
      await once(server, 'listening')
      try {
        const clone = tree({})
        writeLock(clone, lock)
        const run = fetchPacks(clone, lock, {
          retryMs: 1,
          source: `http://127.0.0.1:${server.address().port}`,
          cacheDir: temp(),
        })
        if (unpublished) assert.deepEqual((await run).unpublished, ['models-1-01.tar'])
        else await assert.rejects(run, /HTTP 503/)
      } finally {
        server.close()
      }
    }
  })

  test('an optional pack the release API lists is published: a 404 on its download fails', async () => {
    const MODELS = 'packages/model-library/files/'
    const root = tree({ ...FILES, [`${MODELS}models/a.glb`]: 'glb' })
    const lock = readLock(root)
    const release = temp()
    pack(root, lock, { outDir: release, tag: 'assets-1' })
    const assets = ['img-1-01.tar', 'fonts-1-01.tar', 'models-1-01.tar']
    const fetchMock = mock.method(globalThis, 'fetch', async (url) => {
      if (String(url).startsWith('https://api.github.com/'))
        return Response.json({
          assets: assets.map((name) => ({ name, url: `https://api.example/assets/${name}` })),
        })
      const name = String(url).split('/').at(-1)
      if (name === 'models-1-01.tar') return new Response('Not Found', { status: 404 })
      return new Response(readFileSync(join(release, 'assets-1', name)))
    })
    try {
      const clone = tree({})
      writeLock(clone, lock)
      await assert.rejects(
        fetchPacks(clone, lock, {
          source: `https://github.com/${lock.repo}/releases/download`,
          token: 'test-token',
          retryMs: 1,
          cacheDir: temp(),
        }),
        /models-1-01\.tar: HTTP 404/,
      )
    } finally {
      fetchMock.mock.restore()
    }
  })

  test('keeps a file edited locally unless asked to replace it', async () => {
    const { clone, lock, release } = packedClone()
    mkdirSync(join(clone, IMG), { recursive: true })
    writeFileSync(join(clone, `${IMG}kiln.webp`), 'my edit')
    await fetchPacks(clone, lock, { source: release, cacheDir: temp() })
    assert.equal(readFileSync(join(clone, `${IMG}kiln.webp`), 'utf8'), 'my edit')
    assert.deepEqual(status(clone, lock).changed, [`${IMG}kiln.webp`])
    // older bytes under the same name (a pull of a regenerated picture)
    const got = await fetchPacks(clone, lock, { source: release, cacheDir: temp(), replace: true })
    assert.equal(got.files, 1)
    assert.equal(readFileSync(join(clone, `${IMG}kiln.webp`), 'utf8'), 'kiln')
  })

  test('refuses a pack whose bytes differ from the lock', async () => {
    const { clone, lock, release } = packedClone()
    writeFileSync(join(release, 'assets-1', 'img-1-01.tar'), 'not the pack')
    await assert.rejects(
      fetchPacks(clone, lock, { source: release, cacheDir: temp() }),
      /does not match/,
    )
    assert.ok(status(clone, lock).missing.includes(`${IMG}marsh.webp`))
  })

  test('a kept cache serves the packs again and keeps the ones it held', async () => {
    const { clone, lock, release } = packedClone()
    const cacheDir = temp()
    writeFileSync(join(cacheDir, 'img-0-01.tar'), 'a superseded pack')
    // the machine's cache: another worktree may still need that pack
    await fetchPacks(clone, lock, { source: release, cacheDir, keep: true })
    assert.deepEqual(readdirSync(cacheDir).sort(), [
      'fonts-1-01.tar',
      'img-0-01.tar',
      'img-1-01.tar',
    ])
    // a fresh checkout fetches from the cache alone
    const fresh = tree({})
    writeLock(fresh, lock)
    rmSync(release, { recursive: true })
    const got = await fetchPacks(fresh, lock, { source: release, cacheDir, keep: true })
    assert.equal(got.files, 5)
  })

  test('fetches one group alone', async () => {
    const { clone, lock, release } = packedClone()
    const cacheDir = temp()
    const got = await fetchPacks(clone, lock, {
      source: release,
      cacheDir,
      keep: true,
      groups: groupsOption('fonts'),
    })
    assert.deepEqual(got, { packs: 1, files: 2, unpublished: [] })
    assert.deepEqual(readdirSync(cacheDir), ['fonts-1-01.tar'])
    assert.ok(status(clone, lock).missing.every((rel) => rel.startsWith(IMG)))
    assert.deepEqual(groupsOption(''), [
      'img',
      'fonts',
      'models',
      'svg-library',
      'tts',
      'inpaint',
      'colorize',
      'denoise',
      'motion',
      'music-scores',
      'geo',
      'dict',
      'pdf',
    ])
    assert.throws(() => groupsOption('pictures'), /--only takes img or fonts/)
  })

  test('keeps the packs in the user cache folder of each platform', () => {
    const home = homedir()
    assert.equal(
      userCacheDir({ GLADOFFICE_PACKS_CACHE: '/srv/packs' }, 'linux'),
      resolve('/srv/packs'),
    )
    assert.equal(userCacheDir({}, 'linux'), join(home, '.cache', 'gladoffice', 'packs'))
    assert.equal(userCacheDir({ XDG_CACHE_HOME: '/x' }, 'linux'), join('/x', 'gladoffice', 'packs'))
    assert.equal(userCacheDir({}, 'darwin'), join(home, 'Library', 'Caches', 'gladoffice', 'packs'))
    assert.equal(
      userCacheDir({ LOCALAPPDATA: 'C:/L' }, 'win32'),
      join('C:/L', 'gladoffice', 'packs'),
    )
  })

  test('downloads packs over HTTP and keeps no copy', async () => {
    const { clone, lock, release } = packedClone()
    const server = createServer((req, res) => {
      const path = join(release, decodeURIComponent(new URL(req.url, 'http://x').pathname))
      if (!existsSync(path)) return res.writeHead(404).end()
      createReadStream(path).pipe(res)
    })
    await new Promise((done) => server.listen(0, '127.0.0.1', done))
    const cacheDir = temp()
    try {
      // a trailing slash on the source is the same source
      const source = `http://127.0.0.1:${server.address().port}/`
      assert.equal((await fetchPacks(clone, lock, { source, cacheDir })).files, 5)
    } finally {
      server.close()
    }
    assert.equal(readFileSync(join(clone, `${IMG}kiln.webp`), 'utf8'), 'kiln')
    assert.deepEqual(readdirSync(cacheDir), [])
  })

  /** Serves the packs, spoiling the first `bad` answers for the picture pack with `spoil` */
  async function flaky(release, bad, spoil) {
    let asked = 0
    const server = createServer((req, res) => {
      const body = readFileSync(join(release, req.url))
      if (!req.url.endsWith('img-1-01.tar') || ++asked > bad) return res.end(body)
      spoil(res, body)
    }).listen(0, '127.0.0.1')
    await once(server, 'listening')
    return { server, source: `http://127.0.0.1:${server.address().port}`, asked: () => asked }
  }

  for (const [what, spoil] of [
    ['a server error', (res) => res.writeHead(503).end()],
    [
      'a cut download',
      (res, body) => {
        res.writeHead(200, { 'Content-Length': body.length })
        res.write(body.subarray(0, 512), () => res.destroy())
      },
    ],
    ['damaged bytes', (res, body) => res.end(Buffer.alloc(body.length))],
  ])
    test(`after ${what} the pack is downloaded again, and three in a row fail the fetch`, async () => {
      const { clone, lock, release } = packedClone()
      const twice = await flaky(release, 2, spoil)
      const always = await flaky(release, Infinity, spoil)
      const lines = []
      const cacheDir = temp()
      const log = (line) => lines.push(line)
      try {
        const got = await fetchPacks(clone, lock, {
          source: twice.source,
          cacheDir,
          retryMs: 1,
          log,
        })
        assert.equal(got.files, 5)
        assert.equal(twice.asked(), 3)
        assert.equal(lines.filter((line) => line.endsWith('; trying again')).length, 2)
        assert.deepEqual(readdirSync(cacheDir), [])
        const fresh = tree({})
        writeLock(fresh, lock)
        await assert.rejects(
          fetchPacks(fresh, lock, { source: always.source, cacheDir: temp(), retryMs: 1 }),
        )
        assert.equal(always.asked(), 3)
        assert.ok(status(fresh, lock).missing.includes(`${IMG}kiln.webp`))
      } finally {
        twice.server.close()
        always.server.close()
      }
    })
})

describe('sharing the files between checkouts', () => {
  /** packs FILES; returns the release folder, the lock and a function for a fresh clone */
  function release() {
    const root = tree(FILES)
    const lock = readLock(root)
    const out = temp()
    pack(root, lock, { outDir: out, tag: 'assets-1' })
    const clone = () => {
      const dir = tree({})
      writeLock(dir, lock)
      return dir
    }
    return { lock, out, clone }
  }
  const same = (a, b) => {
    const x = statSync(a)
    const y = statSync(b)
    return x.ino === y.ino && x.dev === y.dev
  }
  /** makes `linkSync` fail like a link across volumes or on a file system without links */
  const failLinks = (code) => {
    mock.method(fs, 'linkSync', () => {
      throw Object.assign(new Error(`${code}: link failed`), { code })
    })
    syncBuiltinESMExports()
  }

  test('a second fetch into another checkout links the files, from one read-only store', async () => {
    const { lock, out, clone } = release()
    const cacheDir = temp()
    const a = clone()
    const lines = []
    const first = await fetchPacks(a, lock, {
      source: out,
      cacheDir,
      keep: true,
      share: true,
      log: (line) => lines.push(line),
    })
    assert.deepEqual(first, { packs: 2, files: 5, unpublished: [] })
    assert.ok(lines.some((line) => /img-1-01\.tar: 3 file\(s\), 3 linked$/.test(line)))
    assert.equal(storePath(cacheDir, 'img-1-01.tar'), join(cacheDir, 'extracted', 'img-1-01'))
    // a pack read from a local release folder is not copied into the cache as well
    assert.deepEqual(readdirSync(cacheDir), ['extracted'])
    // the store alone serves the next checkout: the release is not needed
    rmSync(out, { recursive: true })
    const b = clone()
    assert.deepEqual(
      await fetchPacks(b, lock, { source: out, cacheDir, keep: true, share: true }),
      {
        packs: 2,
        files: 5,
        unpublished: [],
      },
    )
    for (const rel of Object.keys(lock.files)) {
      const store = join(storePath(cacheDir, lock.files[rel][2]), rel)
      assert.ok(same(store, join(a, rel)), `${rel} is a link to the store`)
      assert.ok(same(join(a, rel), join(b, rel)), `${rel} is one file in both checkouts`)
      assert.ok(statSync(join(b, rel)).nlink >= 3, `${rel}: store and two checkouts`)
      assert.equal(statSync(join(b, rel)).mode & 0o222, 0, `${rel} is read-only`)
    }
    assert.equal(readFileSync(join(b, `${IMG}marsh.webp`), 'utf8'), FILES[`${IMG}marsh.webp`])
    assert.deepEqual(status(b, lock), {
      unpacked: [],
      changed: [],
      missing: [],
      optionalMissing: [],
    })
  })

  test('copies where the link fails: another volume, or a file system without links', async () => {
    for (const code of ['EXDEV', 'EPERM']) {
      const { lock, out, clone } = release()
      const cacheDir = temp()
      const a = clone()
      const lines = []
      failLinks(code)
      const got = await fetchPacks(a, lock, {
        source: out,
        cacheDir,
        keep: true,
        share: true,
        log: (line) => lines.push(line),
      })
      assert.equal(got.files, 5)
      assert.ok(lines.some((line) => /3 file\(s\), 0 linked, 3 copied/.test(line)))
      for (const rel of Object.keys(lock.files)) {
        const store = join(storePath(cacheDir, lock.files[rel][2]), rel)
        assert.ok(readFileSync(join(a, rel)).equals(readFileSync(store)), `${rel} is a copy`)
        assert.ok(!same(store, join(a, rel)))
        assert.equal(statSync(join(a, rel)).nlink, 1)
        // a copy is the checkout's own file: editable
        assert.ok(statSync(join(a, rel)).mode & 0o200)
      }
      assert.deepEqual(status(a, lock), {
        unpacked: [],
        changed: [],
        missing: [],
        optionalMissing: [],
      })
      mock.restoreAll()
      syncBuiltinESMExports()
    }
  })

  test('refuses a differing file that is already there, and replaces it only on request', async () => {
    const { lock, out, clone } = release()
    const cacheDir = temp()
    const a = clone()
    await fetchPacks(a, lock, { source: out, cacheDir, keep: true, share: true })
    const store = join(storePath(cacheDir, 'img-1-01.tar'), `${IMG}kiln.webp`)
    const target = join(a, `${IMG}kiln.webp`)
    // an edit that swaps the file (an in-place write to the shared inode fails: it is read-only)
    rmSync(target)
    writeFileSync(target, 'my edit')
    assert.throws(() => placeFile(store, target), /exists with other bytes.*not overwritten/)
    assert.equal(readFileSync(target, 'utf8'), 'my edit')
    // a fetch keeps it, like before
    await fetchPacks(a, lock, { source: out, cacheDir, keep: true, share: true })
    assert.equal(readFileSync(target, 'utf8'), 'my edit')
    // --replace takes a fresh link; the store is never written through
    const got = await fetchPacks(a, lock, {
      source: out,
      cacheDir,
      keep: true,
      share: true,
      replace: true,
    })
    assert.equal(got.files, 1)
    assert.equal(readFileSync(target, 'utf8'), 'kiln')
    assert.equal(readFileSync(store, 'utf8'), 'kiln')
    assert.ok(same(store, target))
    // the same bytes already there (a copy from before) are left alone
    rmSync(target)
    writeFileSync(target, 'kiln')
    assert.equal(placeFile(store, target), 'present')
    assert.ok(!same(store, target))
    assert.equal(placeFile(store, target, { replace: true }), 'link')
    assert.ok(same(store, target))
  })

  test('builds a damaged store again, and a store of an unpublished pack waits as before', async () => {
    const { lock, out, clone } = release()
    const cacheDir = temp()
    await fetchPacks(clone(), lock, { source: out, cacheDir, keep: true, share: true })
    const store = storePath(cacheDir, 'img-1-01.tar')
    rmSync(join(store, `${IMG}kiln.webp`))
    writeFileSync(join(store, 'stray.txt'), 'left behind')
    const b = clone()
    await fetchPacks(b, lock, { source: out, cacheDir, keep: true, share: true })
    assert.equal(readFileSync(join(b, `${IMG}kiln.webp`), 'utf8'), 'kiln')
    assert.ok(!existsSync(join(store, 'stray.txt')))
    assert.deepEqual(readdirSync(join(cacheDir, 'extracted')).sort(), ['fonts-1-01', 'img-1-01'])
    // a pack that is not at the source, with no store: an optional one is left out
    const MODELS = 'packages/model-library/files/'
    const root = tree({ [`${MODELS}models/a.glb`]: 'glb' })
    const modelLock = readLock(root)
    pack(root, modelLock, { outDir: temp(), tag: 'assets-2' })
    const sparse = tree({})
    writeLock(sparse, modelLock)
    const got = await fetchPacks(sparse, modelLock, {
      source: temp(),
      cacheDir: temp(),
      keep: true,
      share: true,
    })
    assert.deepEqual(got, { packs: 0, files: 0, unpublished: ['models-2-01.tar'] })
  })

  test('without share the files are plain copies, as in CI', async () => {
    const { lock, out, clone } = release()
    const a = clone()
    const cacheDir = temp()
    await fetchPacks(a, lock, { source: out, cacheDir })
    assert.equal(statSync(join(a, `${IMG}kiln.webp`)).nlink, 1)
  })
})

describe('writing into fetched folders', () => {
  /** a read-only store file and a checkout file that is a hard link to it */
  function linked() {
    const dir = temp()
    const store = join(dir, 'store.webp')
    const file = join(dir, 'checkout.webp')
    writeFileSync(store, 'pinned')
    chmodSync(store, 0o444)
    linkSync(store, file)
    return { dir, store, file }
  }

  test('a write replaces a hard link shared with the store and leaves the store as pinned', () => {
    const { store, file } = linked()
    // the plain write is what failed: the file is read-only
    if (process.platform !== 'win32' && process.getuid?.() !== 0)
      assert.throws(() => writeFileSync(file, 'new'), /EACCES|EPERM/)
    writeFileUnshared(file, 'new')
    assert.equal(readFileSync(file, 'utf8'), 'new')
    assert.equal(readFileSync(store, 'utf8'), 'pinned')
    assert.equal(statSync(file).nlink, 1)
    assert.equal(statSync(store).nlink, 1)
  })

  test('a copy replaces a hard link too, and onto itself changes nothing', () => {
    const { dir, store, file } = linked()
    const from = join(dir, 'source.webp')
    writeFileSync(from, 'drawn')
    copyFileUnshared(from, file)
    assert.equal(readFileSync(file, 'utf8'), 'drawn')
    assert.equal(readFileSync(store, 'utf8'), 'pinned')
    copyFileUnshared(from, from)
    assert.equal(readFileSync(from, 'utf8'), 'drawn')
  })

  test('a file nothing else links to is written in place, and a missing one is created', () => {
    const dir = temp()
    const own = join(dir, 'own.json')
    writeFileSync(own, 'a')
    const inode = statSync(own).ino
    assert.equal(unshare(own), false)
    writeFileUnshared(own, 'b')
    assert.equal(readFileSync(own, 'utf8'), 'b')
    assert.equal(statSync(own).ino, inode)
    assert.equal(unshare(join(dir, 'absent.json')), false)
    writeFileUnshared(join(dir, 'new.json'), 'c')
    assert.equal(readFileSync(join(dir, 'new.json'), 'utf8'), 'c')
  })
})
