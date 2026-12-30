// SPDX-License-Identifier: Apache-2.0
// Snapshot packs: the template data and the music library as one pack per group
// (docs/spec/architecture.md, Large files outside git).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, test } from 'node:test'
import { formatLock, pack, readLock, status, storePath, writeLock } from '../packs/packs-lib.mjs'
import {
  editSnapshot,
  editedFiles,
  fetchSnapshot,
  fileAt,
  historyPath,
  packSnapshot,
  requireEditable,
  saveSnapshot,
  snapshotOf,
  snapshotState,
} from '../packs/snapshots.mjs'

const dirs = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function temp() {
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-snapshots-'))
  dirs.push(dir)
  return dir
}

const put = (root, files) => {
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true })
    writeFileSync(join(root, rel), body)
  }
}
const read = (root, rel) => readFileSync(join(root, rel), 'utf8')

const T = 'packages/templates/'
const M = 'packages/music-library/library/'
const FERN = `${T}templates/fern.json`
const KILN = `${T}templates/kiln.json`
const FERN_FR = `${T}translations/fr/fern.json`
const PICTURES = `${T}assets/manifest.json`
const CATALOG = `${T}src/catalog/poster.json`
const TEMPLATES = {
  [FERN]: '{"id":"fern"}',
  [KILN]: '{"id":"kiln"}',
  [FERN_FR]: '{}',
  [PICTURES]: '{"assets":{}}',
  [CATALOG]: '[]',
}
const MUSIC = { [`${M}catalog.json`]: '{}', [`${M}pieces/air.gladmusic`]: 'air' }
/** beside a group's files, never the group's */
const OTHERS = {
  [`${M}LICENSE-CONTENT`]: 'CC0',
  [`${M}scores/air.mxl`]: 'score',
  [`${T}assets/img/fern.webp`]: 'picture',
  [`${T}src/index.json`]: '[]',
}

/** a repository with these files committed */
function repository(files) {
  const root = temp()
  put(root, files)
  const git = (...args) =>
    execFileSync('git', ['-C', root, '-c', 'user.name=T', '-c', 'user.email=t@t', ...args], {
      encoding: 'utf8',
    }).trim()
  const commit = () => {
    git('add', '-A')
    git('commit', '-qm', 'files')
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q')
  return { root, git, commit, head: commit() }
}

const sourcesOf = (files) =>
  Object.fromEntries(Object.entries(files).filter(([rel]) => !rel.startsWith(`${T}src/`)))

/** packs `files` as a release in `out`, pinned in `lock` */
async function release(lock, group, files, tag, out) {
  const root = temp()
  put(root, files)
  const clone = repository(sourcesOf(files)).root
  // no pin of its own: this folder stands for a checkout with the group in git
  const own = { ...lock, snapshots: undefined }
  await packSnapshot(root, own, group, {
    tag,
    outDir: out,
    cacheDir: temp(),
    clone,
    generate: false,
  })
  lock.snapshots = { ...lock.snapshots, ...own.snapshots }
}

/** a release of `files`, and what a checkout needs to fetch it */
async function published(group = 'templates', files = TEMPLATES) {
  const out = temp()
  const cacheDir = temp()
  const lock = readLock(temp())
  await release(lock, group, files, 'assets-1', out)
  const options = { source: out, cacheDir, keep: true, share: true }
  return { out, lock, cacheDir, options }
}

const inode = (path) => statSync(path).ino
const present = (root, files) => {
  for (const [rel, body] of Object.entries(files)) assert.equal(read(root, rel), body, rel)
}

test('a path belongs to its snapshot group, and what stays or has its own pack to none', () => {
  for (const rel of Object.keys(TEMPLATES)) assert.equal(snapshotOf(rel), 'templates', rel)
  for (const rel of Object.keys(MUSIC)) assert.equal(snapshotOf(rel), 'music', rel)
  for (const rel of Object.keys(OTHERS)) assert.equal(snapshotOf(rel), null, rel)
  assert.equal(snapshotOf(`${T}templates`), 'templates')
  assert.equal(snapshotOf(`${T}templates.md`), null)
})

describe('while the files are in git', () => {
  test('nothing is fetched, refused or changed', async () => {
    const root = temp()
    put(root, TEMPLATES)
    const lock = readLock(root)
    assert.equal(snapshotState(root, lock, 'templates'), 'tracked')
    assert.equal(await fetchSnapshot(root, lock, 'templates', { cacheDir: temp() }), 0)
    present(root, TEMPLATES)
    requireEditable(join(root, FERN), root)
    assert.equal(historyPath(join(root, FERN), root), join(root, FERN))
    await assert.rejects(editSnapshot(root, lock, 'templates', {}), /still in git/)
    assert.doesNotMatch(formatLock(lock), /snapshots/)
  })

  test("the PDF editor's files are packed only when the group is named, and checked from then on", () => {
    const root = temp()
    const rel = 'apps/pdf/assets/tessdata/eng.traineddata.gz'
    put(root, { [rel]: 'data' })
    const lock = readLock(root)
    assert.deepEqual(status(root, lock).unpacked, [])
    assert.deepEqual(pack(root, lock, { outDir: temp(), tag: 'assets-1' }), [])
    const made = pack(root, lock, { outDir: temp(), tag: 'assets-1', groups: ['pdf'] })
    assert.deepEqual(made, ['pdf-1-01.tar'])
    put(root, { [rel]: 'other' })
    assert.deepEqual(status(root, lock).changed, [rel])
  })
})

describe('fetching', () => {
  test('two worktrees share one read-only store, and a second fetch has nothing to do', async () => {
    const { lock, options, cacheDir } = await published()
    const [a, b] = [temp(), temp()]
    put(a, OTHERS)
    assert.equal(snapshotState(a, lock, 'templates'), 'stale')
    // at once, as two agents do
    const placed = await Promise.all(
      [a, b].map((root) => fetchSnapshot(root, lock, 'templates', options)),
    )
    assert.deepEqual(placed, [5, 5])
    present(a, { ...TEMPLATES, ...OTHERS })
    present(b, TEMPLATES)
    assert.equal(inode(join(a, FERN)), inode(join(b, FERN)))
    assert.equal(statSync(join(a, FERN)).mode & 0o222, 0)
    assert.equal(snapshotState(a, lock, 'templates'), 'ok')
    assert.equal(await fetchSnapshot(a, lock, 'templates', options), 0)
    // the pack and its store, no half-made folder
    assert.equal(readdirSync(join(cacheDir, 'extracted')).length, 1)
  })

  test('a pack of other bytes than the pin never reaches the store or the checkout', async () => {
    const { out, lock, options, cacheDir } = await published()
    const { pack: name } = lock.snapshots.templates
    const path = join(out, 'assets-1', name)
    const bytes = readFileSync(path)
    bytes[bytes.length - 1] ^= 1
    writeFileSync(path, bytes)
    const root = temp()
    await assert.rejects(fetchSnapshot(root, lock, 'templates', options), /does not match packs/)
    // nor one the pin's hash fits and its number of files does not
    const other = await published('templates', { ...TEMPLATES, [KILN]: '{}' })
    other.lock.snapshots.templates.files++
    await assert.rejects(
      fetchSnapshot(root, other.lock, 'templates', other.options),
      /holds 5 files, packs.json says 6/,
    )
    assert.equal(existsSync(storePath(cacheDir, name)), false)
    assert.equal(existsSync(storePath(other.cacheDir, name)), false)
    assert.equal(existsSync(join(root, FERN)), false)
    assert.equal(snapshotState(root, lock, 'templates'), 'stale')
  })

  test('an extracted pack of the same name and other bytes is not taken for the pinned one', async () => {
    const { lock, options } = await published('music', MUSIC)
    await fetchSnapshot(temp(), lock, 'music', options)
    // packed again under its tag, as after a rehearsal: the same name and number of files
    const source = temp()
    const next = { ...MUSIC, [`${M}pieces/air.gladmusic`]: 'final' }
    await release(lock, 'music', next, 'assets-1', source)
    const root = temp()
    await fetchSnapshot(root, lock, 'music', { ...options, source })
    present(root, next)
  })

  test('a checkout with an earlier pack of the same name is stale, and keeps its files unasked', async () => {
    const { lock, options } = await published('music', MUSIC)
    const root = temp()
    await fetchSnapshot(root, lock, 'music', options)
    assert.equal(snapshotState(root, lock, 'music'), 'ok')
    const source = temp()
    const next = { ...MUSIC, [`${M}pieces/air.gladmusic`]: 'final' }
    await release(lock, 'music', next, 'assets-1', source)
    assert.equal(snapshotState(root, lock, 'music'), 'stale')
    const again = { ...options, source }
    await assert.rejects(fetchSnapshot(root, lock, 'music', again), /not overwritten/)
    present(root, MUSIC)
    await fetchSnapshot(root, lock, 'music', { ...again, replace: true })
    present(root, next)
    // a stamp from before it held the hash
    put(root, { '.cache/snapshots/music': `${lock.snapshots.music.pack}\n` })
    assert.equal(snapshotState(root, lock, 'music'), 'ok')
  })

  test('a changed pin replaces the files and leaves the neighbours', async () => {
    const { out, lock, options } = await published('music', MUSIC)
    const root = temp()
    put(root, OTHERS)
    await fetchSnapshot(root, lock, 'music', options)
    const next = { [`${M}catalog.json`]: '{"v":2}', [`${M}pieces/bell.gladmusic`]: 'bell' }
    await release(lock, 'music', next, 'assets-2', out)
    assert.equal(snapshotState(root, lock, 'music'), 'stale')
    assert.equal(await fetchSnapshot(root, lock, 'music', options), 2)
    present(root, { ...next, ...OTHERS })
    assert.equal(existsSync(join(root, `${M}pieces/air.gladmusic`)), false)
    assert.equal(snapshotState(root, lock, 'music'), 'ok')
  })

  test('a file changed or added here is refused, and replaced only on request', async () => {
    const { out, lock, options, cacheDir } = await published()
    const root = temp()
    await fetchSnapshot(root, lock, 'templates', options)
    // what an editor that saves by renaming does to a link
    rmSync(join(root, FERN))
    put(root, { [FERN]: 'mine', [`${T}templates/new.json`]: 'new' })
    assert.deepEqual(editedFiles(root, 'templates', cacheDir), [FERN, `${T}templates/new.json`])
    assert.equal(snapshotState(root, lock, 'templates'), 'stale')
    await assert.rejects(fetchSnapshot(root, lock, 'templates', options), /2 file\(s\).*fern/)
    await release(lock, 'templates', { ...TEMPLATES, [KILN]: 'v2' }, 'assets-2', out)
    await assert.rejects(fetchSnapshot(root, lock, 'templates', options), /not overwritten/)
    assert.equal(read(root, FERN), 'mine')
    assert.equal(read(root, KILN), TEMPLATES[KILN])
    await fetchSnapshot(root, lock, 'templates', { ...options, replace: true })
    present(root, { ...TEMPLATES, [KILN]: 'v2' })
    assert.equal(existsSync(join(root, `${T}templates/new.json`)), false)
  })

  test('a fetch cut short is not complete, and the next one finishes it', async () => {
    const { out, lock, options } = await published()
    const root = temp()
    await fetchSnapshot(root, lock, 'templates', options)
    const old = lock.snapshots.templates.pack
    await release(lock, 'templates', { ...TEMPLATES, [KILN]: 'v2' }, 'assets-2', out)
    const now = lock.snapshots.templates.pack
    // stopped between the packs: one file new, one old, the rest not there
    await fetchSnapshot(temp(), lock, 'templates', options)
    for (const rel of [KILN, FERN_FR, PICTURES, CATALOG]) rmSync(join(root, rel))
    put(root, { [KILN]: 'v2', [`.cache/snapshots/templates`]: `${old} ${now} fetching\n` })
    assert.equal(snapshotState(root, lock, 'templates'), 'stale')
    await fetchSnapshot(root, lock, 'templates', options)
    present(root, { ...TEMPLATES, [KILN]: 'v2' })
    assert.equal(snapshotState(root, lock, 'templates'), 'ok')
  })

  test('files deleted under the stamp are noticed and fetched again', async () => {
    const { lock, options, cacheDir } = await published()
    const root = temp()
    await fetchSnapshot(root, lock, 'templates', options)
    rmSync(join(root, `${T}templates`), { recursive: true })
    assert.equal(snapshotState(root, lock, 'templates'), 'stale')
    // and a store that lost files is made again
    rmSync(join(storePath(cacheDir, lock.snapshots.templates.pack), KILN))
    await fetchSnapshot(root, lock, 'templates', options)
    present(root, TEMPLATES)
  })

  test('copies are files of their own, and without a cache nothing is left behind', async () => {
    const { lock, options } = await published()
    const copied = temp()
    await fetchSnapshot(copied, lock, 'templates', { ...options, share: false })
    const bare = temp()
    const cacheDir = join(bare, '.cache', 'packs')
    await fetchSnapshot(bare, lock, 'templates', { source: options.source, cacheDir })
    for (const root of [copied, bare]) {
      present(root, TEMPLATES)
      assert.equal(statSync(join(root, FERN)).nlink, 1)
      writeFileSync(join(root, FERN), 'mine')
    }
    assert.deepEqual(readdirSync(join(cacheDir, 'extracted')), [])
  })
})

describe('editing', () => {
  /** a checkout with the templates fetched, and the clone they were packed from */
  async function editing() {
    const { out, lock, options, cacheDir } = await published()
    const root = temp()
    writeLock(root, lock)
    await fetchSnapshot(root, lock, 'templates', options)
    const clone = repository(sourcesOf(TEMPLATES))
    const edit = (more = {}) =>
      editSnapshot(root, lock, 'templates', { clone: clone.root, ...options, ...more })
    const save = (more = {}) =>
      saveSnapshot(root, lock, 'templates', { clone: clone.root, ...more })
    return { root, lock, clone, edit, save, out, options, cacheDir }
  }

  test('a tool that adds or deletes files is sent to assets:edit', async () => {
    const { root, edit } = await editing()
    const folder = join(root, `${T}translations`)
    assert.throws(() => requireEditable(folder, root), /assets:edit templates/)
    requireEditable(join(root, `${T}src/index.json`), root)
    requireEditable(join(temp(), 'templates'), root)
    await edit()
    requireEditable(folder, root)
  })

  test('the copies are writable and never the store, and a fetch leaves them alone', async () => {
    const { root, lock, edit, options, cacheDir } = await editing()
    await edit()
    assert.equal(snapshotState(root, lock, 'templates'), 'edit')
    writeFileSync(join(root, FERN), 'mine')
    writeFileSync(join(root, CATALOG), 'rebuilt')
    const store = storePath(cacheDir, lock.snapshots.templates.pack)
    present(store, TEMPLATES)
    assert.equal(await fetchSnapshot(root, lock, 'templates', options), 0)
    assert.equal(read(root, FERN), 'mine')
    await assert.rejects(edit(), /being edited already/)
  })

  test('editing starts from the clone, and not over a local change', async () => {
    const { root, clone, edit } = await editing()
    put(clone.root, { [FERN]: 'newer' })
    clone.commit()
    rmSync(join(root, KILN))
    put(root, { [KILN]: 'mine' })
    await assert.rejects(edit(), /changed here and not overwritten/)
    assert.equal(read(root, KILN), 'mine')
    await edit({ replace: true })
    present(root, { ...TEMPLATES, [FERN]: 'newer' })
  })

  test('saving mirrors changes, additions and deletions of the sources only', async () => {
    const { root, clone, edit, save } = await editing()
    assert.throws(() => save(), /not being edited/)
    await edit()
    put(root, { [FERN]: 'mine', [`${T}templates/new.json`]: 'new', [CATALOG]: 'rebuilt' })
    rmSync(join(root, KILN))
    assert.deepEqual(save(), { written: 2, deleted: 1 })
    assert.equal(read(clone.root, FERN), 'mine')
    assert.equal(existsSync(join(clone.root, KILN)), false)
    assert.equal(existsSync(join(clone.root, CATALOG)), false)
  })

  test("saving never undoes the clone's own changes unasked", async () => {
    const { root, clone, edit, save } = await editing()
    await edit()
    put(root, { [FERN]: 'mine' })
    put(clone.root, { [KILN]: 'theirs' })
    assert.throws(() => save(), /uncommitted changes/)
    clone.commit()
    assert.throws(() => save(), /would undo .*kiln/)
    assert.equal(read(clone.root, KILN), 'theirs')
    // our own saved and committed change is no such undoing
    put(clone.root, { [KILN]: TEMPLATES[KILN] })
    clone.commit()
    save()
    clone.commit()
    put(root, { [FERN]: 'mine again' })
    assert.deepEqual(save(), { written: 1, deleted: 0 })
    put(clone.root, { [KILN]: 'theirs' })
    save({ replace: true })
    assert.equal(read(clone.root, KILN), TEMPLATES[KILN])
  })

  test('without a record of where the edit began, only the first save of a group is taken', () => {
    const assets = repository({ 'README.md': 'assets' })
    const lock = readLock(temp())
    const save = (root, more = {}) =>
      saveSnapshot(root, lock, 'music', { clone: assets.root, ...more })
    const [first, second] = [temp(), temp()]
    const air = `${M}pieces/air.gladmusic`
    put(first, { ...MUSIC, [air]: 'theirs' })
    put(second, MUSIC)
    assert.deepEqual(save(first), { written: 2, deleted: 0 })
    assets.commit()
    assert.throws(() => save(second), /assets:save music --replace/)
    assert.equal(read(assets.root, air), 'theirs')
    assert.deepEqual(save(second, { replace: true }), { written: 1, deleted: 0 })
  })

  test('packing wants the clone committed and equal, and pins its commit', async () => {
    const { root, lock, clone, edit, save, out, options, cacheDir } = await editing()
    const packing = (tag, generate = false) =>
      packSnapshot(root, lock, 'templates', {
        tag,
        outDir: out,
        cacheDir,
        clone: clone.root,
        generate,
      })
    await assert.rejects(packing('assets-2'), /not being edited/)
    await edit()
    put(root, { [FERN]: 'mine', [CATALOG]: 'rebuilt' })
    await assert.rejects(packing('assets-1'), /already in packs/)
    await assert.rejects(packing('assets-2'), /differs from this checkout/)
    // the generator takes an hour: an unsaved edit is refused before it starts
    put(root, { 'packages/templates/scripts/build-index.mjs': 'process.exit(1)' })
    await assert.rejects(packing('assets-2', true), /differs from this checkout/)
    save()
    await assert.rejects(packing('assets-2'), /uncommitted changes/)
    const commit = clone.commit()
    // the picture check of the checkout this folder stands for
    put(root, { 'tools/check-picture-sites.mjs': '' })
    assert.equal(await packing('assets-2'), 'templates-2.tar.zst')
    const pin = lock.snapshots.templates
    assert.deepEqual([pin.tag, pin.files, pin.commit], ['assets-2', 5, commit])
    writeLock(root, lock)
    assert.deepEqual(readLock(root).snapshots, lock.snapshots)
    await fetchSnapshot(root, lock, 'templates', { ...options, replace: true })
    assert.equal(snapshotState(root, lock, 'templates'), 'ok')
    present(root, { ...TEMPLATES, [FERN]: 'mine', [CATALOG]: 'rebuilt' })
  })

  test('a second edit from the pack cannot overwrite the first import', async () => {
    const { lock, options } = await published('music', MUSIC)
    const { root: clone, commit } = repository({ [FERN]: 'fern' })
    const save = (root) => saveSnapshot(root, lock, 'music', { clone })
    const [first, second] = [temp(), temp()]
    for (const root of [first, second])
      await editSnapshot(root, lock, 'music', { ...options, clone })
    const air = `${M}pieces/air.gladmusic`
    put(first, { [air]: 'revised' })
    save(first)
    commit()
    assert.throws(() => save(second), /assets:save music --replace/)
    assert.equal(read(clone, air), 'revised')
  })

  test('a group the clone does not hold yet is edited from its pack and enters with the first save', async () => {
    const { lock, options, out, cacheDir } = await published('music', MUSIC)
    const root = temp()
    put(root, OTHERS)
    const assets = repository({ [FERN]: 'fern' })
    const clone = assets.root
    await editSnapshot(root, lock, 'music', { ...options, clone })
    present(root, MUSIC)
    put(root, { [`${M}pieces/bell.gladmusic`]: 'bell' })
    assert.deepEqual(saveSnapshot(root, lock, 'music', { clone }), { written: 3, deleted: 0 })
    const commit = assets.commit()
    await packSnapshot(root, lock, 'music', { tag: 'assets-2', outDir: out, cacheDir, clone })
    assert.equal(lock.snapshots.music.files, 3)
    assert.equal(lock.snapshots.music.commit, commit)
    assert.equal(read(clone, FERN), 'fern')
  })

  test('older versions are read from the clone once the group left git', async () => {
    const { root } = await editing()
    const clone = () => '/clone'
    assert.equal(historyPath(join(root, FERN), root, clone), join('/clone', FERN))
    assert.equal(historyPath(join(root, 'README.md'), root, clone), join(root, 'README.md'))
    const assets = repository({ [FERN]: 'old' })
    put(assets.root, { [FERN]: 'new' })
    const at = (ref, rel) => fileAt(ref, join(root, rel), root, () => assets.root)?.toString()
    assert.equal(at('HEAD', FERN), 'old')
    assert.equal(at('HEAD', KILN), undefined)
    assert.equal(at('no-such-ref', FERN), undefined)
  })
})

test('a file the pack may not hold is refused before it is written', async () => {
  const { out, lock, options } = await published('music', MUSIC)
  // a pack of the other group under this one's pin
  await release(lock, 'templates', TEMPLATES, 'assets-1', out)
  const { pack: name, ...pin } = lock.snapshots.templates
  lock.snapshots.music = { pack: name, ...pin }
  const root = temp()
  chmodSync(root, 0o755)
  await assert.rejects(fetchSnapshot(root, lock, 'music', options), /not a file of music/)
  assert.equal(existsSync(join(root, FERN)), false)
})
