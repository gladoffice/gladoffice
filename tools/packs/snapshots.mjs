// SPDX-License-Identifier: Apache-2.0
/**
 * Snapshot packs (docs/spec/architecture.md, Large files outside git): the template data and
 * the music library, 80,000 small files, as one zstd tar per group, pinned as a whole under
 * `snapshots` in packs.json. A group without a pin is still in git, and nothing here touches it.
 */
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  chmodSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'
// the namespace, not the zstd names: `packs.mjs hint` must load on an older Node too
import zlib from 'node:zlib'
import { mainCheckoutParent } from '../corpus/corpus.mjs'
import {
  REPO_ROOT,
  extractTar,
  obtainPack,
  placeFile,
  readLock,
  sameFile,
  sha256File,
  storePath,
  writeTar,
} from './packs-lib.mjs'

const TEMPLATES = 'packages/templates/'
const MUSIC = 'packages/music-library/library/'
const PICTURES = `${TEMPLATES}assets/manifest.json`

/**
 * `sources` are edited, and their git is a clone of gladoffice/assets; `generated` are written
 * from them by the script `generate`; `keep` is not in the pack.
 */
const SNAPSHOTS = {
  templates: {
    sources: [
      'templates/',
      'translations/',
      'lexicon/',
      ...['manifest', 'library', 'library-exclude', 'picture-mediums'].map(
        (name) => `assets/${name}.json`,
      ),
    ].map((path) => TEMPLATES + path),
    generated: ['search/', 'catalog/', 'library/'].map((path) => `${TEMPLATES}src/${path}`),
    generate: `${TEMPLATES}scripts/build-index.mjs`,
    keep: [],
  },
  music: {
    sources: [MUSIC],
    generated: [],
    keep: [`${MUSIC}LICENSE-CONTENT`, `${MUSIC}scores/`],
  },
}
export const SNAPSHOT_GROUPS = Object.keys(SNAPSHOTS)

/** cut-short copies, and the search indexes a template-site build may leave behind */
const NOT_DATA = /\.(part|idx|cjk)$/

const within = (rel, path) => (path.endsWith('/') ? `${rel}/`.startsWith(path) : rel === path)

/** The snapshot group of a repository-relative path, or null */
export function snapshotOf(rel) {
  for (const [group, { sources, generated, keep }] of Object.entries(SNAPSHOTS))
    if (
      [...sources, ...generated].some((path) => within(rel, path)) &&
      !keep.some((path) => within(rel, path))
    )
      return group
  return null
}

/** The files of `group` below `root`, repository-relative */
function listFiles(root, group, paths) {
  const { sources, generated } = SNAPSHOTS[group]
  const out = []
  for (const path of paths ?? [...sources, ...generated]) {
    if (!existsSync(join(root, path))) continue
    const found = path.endsWith('/')
      ? readdirSync(join(root, path), { recursive: true, withFileTypes: true })
          .filter((entry) => !entry.isDirectory())
          .map((entry) => relative(root, join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
      : [path]
    out.push(...found.filter((rel) => snapshotOf(rel) === group && !NOT_DATA.test(rel)))
  }
  return out.sort()
}

const stampPath = (root, group) => join(root, '.cache', 'snapshots', group)

/** The words of the stamp: the pack in place and its SHA-256; `edit` and a commit; else a change cut short */
function readStamp(root, group) {
  const path = stampPath(root, group)
  return existsSync(path) ? readFileSync(path, 'utf8').trim().split(' ') : []
}

function writeStamp(root, group, ...words) {
  mkdirSync(dirname(stampPath(root, group)), { recursive: true })
  writeFileSync(stampPath(root, group), `${words.join(' ')}\n`)
}

/**
 * `tracked`: still in git; `edit`: writable copies (`assets:edit`); `ok`: the pinned pack, whole;
 * `stale`: anything else.
 */
export function snapshotState(root, lock, group) {
  const pin = lock.snapshots?.[group]
  if (!pin) return 'tracked'
  const stamp = readStamp(root, group)
  if (stamp[0] === 'edit') return 'edit'
  // a tag packed again gives another pack of the same name; an older stamp has no hash
  const whole = [pin.pack, `${pin.pack} ${pin.sha256}`].includes(stamp.join(' '))
  return whole && listFiles(root, group).length === pin.files ? 'ok' : 'stale'
}

function sameContent(a, b) {
  if (!existsSync(a) || !existsSync(b)) return false
  if (sameFile(a, b)) return true
  return statSync(a).size === statSync(b).size && readFileSync(a).equals(readFileSync(b))
}

const some = (list) => `${list.length} file(s), e.g. ${list[0]}`
const NOT_OVERWRITTEN = 'changed here and not overwritten (--replace drops the change)'

/** The files on disk that no pack the stamp names holds with the same bytes */
export function editedFiles(root, group, cacheDir, stores = []) {
  const known = [
    ...stores,
    ...readStamp(root, group)
      .filter((word) => word.endsWith('.tar.zst'))
      .map((name) => storePath(cacheDir, name)),
  ]
  return listFiles(root, group).filter(
    (rel) => !known.some((store) => sameContent(join(store, rel), join(root, rel))),
  )
}

/** The folder holding the pinned pack's files, extracted when it is not there whole. */
async function openStore(lock, group, { source, cacheDir, keep, token, retryMs, log }) {
  const pin = lock.snapshots[group]
  const store = storePath(cacheDir, pin.pack)
  // a tag packed again gives another pack of the same name, often with as many files
  const hash = (dir) => join(dir, 'pack.sha256')
  const whole = () =>
    existsSync(hash(store)) &&
    readFileSync(hash(store), 'utf8') === pin.sha256 &&
    listFiles(store, group).length === pin.files
  if (keep && whole()) return store
  const packed = join(cacheDir, pin.pack)
  const cached = keep && existsSync(packed) && sha256File(packed) === pin.sha256
  const path = cached
    ? packed
    : await obtainPack(source, { ...lock, packs: { [pin.pack]: pin } }, pin.pack, packed, {
        token,
        log,
        retryMs,
      })
  // its own name, so two worktrees that fetch at once never write one folder
  const tmp = `${store}.part-${randomUUID()}`
  mkdirSync(dirname(store), { recursive: true })
  try {
    await pipeline(
      createReadStream(path),
      zlib.createZstdDecompress(),
      createWriteStream(`${tmp}.tar`),
    )
    const target = (name) => {
      if (snapshotOf(name) !== group || /(^|[\\/])\.\.([\\/]|$)/.test(name))
        throw new Error(`${pin.pack} holds ${name}, which is not a file of ${group}`)
      return { dest: join(tmp, name) }
    }
    extractTar(`${tmp}.tar`, { get: target })
    const files = listFiles(tmp, group)
    if (files.length !== pin.files)
      throw new Error(`${pin.pack} holds ${files.length} files, packs.json says ${pin.files}`)
    if (keep) for (const rel of files) chmodSync(join(tmp, rel), 0o444)
    writeFileSync(hash(tmp), pin.sha256)
    if (existsSync(store) && !(keep && whole())) renameSync(store, `${tmp}.old`)
    try {
      renameSync(tmp, store)
    } catch (error) {
      // another worktree was first
      if (!whole()) throw error
    }
  } finally {
    for (const left of [tmp, `${tmp}.tar`, `${tmp}.old`])
      rmSync(left, { recursive: true, force: true })
    if (!keep && path === packed) rmSync(packed, { force: true })
  }
  return store
}

/**
 * Puts the pinned pack's files of `group` in place; returns how many it placed (0: nothing to
 * do). `keep`, `share` and the other options are those of `fetchPacks`.
 */
export async function fetchSnapshot(root, lock, group, options) {
  const { cacheDir, replace = false, keep = false, share = false, log } = options
  const state = snapshotState(root, lock, group)
  if (state === 'tracked' || (state === 'ok' && !replace)) return 0
  if (state === 'edit' && !replace) {
    log?.(`${group}: being edited (assets:edit), left as it is`)
    return 0
  }
  const { pack, sha256 } = lock.snapshots[group]
  const store = await openStore(lock, group, options)
  try {
    const edited = editedFiles(root, group, cacheDir, [store])
    if (state === 'ok' && !edited.length) return 0
    if (edited.length && !replace) throw new Error(`${group}: ${some(edited)}, ${NOT_OVERWRITTEN}`)
    // both packs' names until every file is in place: after a stop, the next fetch knows them
    const before = readStamp(root, group).filter((word) => word.endsWith('.tar.zst'))
    writeStamp(root, group, ...before, pack, 'fetching')
    for (const rel of listFiles(root, group)) rmSync(join(root, rel))
    const files = listFiles(store, group)
    for (const rel of files) placeFile(join(store, rel), join(root, rel), { link: share || !keep })
    writeStamp(root, group, pack, sha256)
    log?.(`${pack}: ${files.length} file(s)`)
    return files.length
  } finally {
    if (!keep) rmSync(store, { recursive: true, force: true })
  }
}

/** Where the clone of gladoffice/assets is */
export const assetsClone = () =>
  resolve(process.env.GLADOFFICE_ASSETS_CLONE || join(mainCheckoutParent(), 'assets'))

/** git's output in the clone; fails when there is no clone there */
function cloneGit(clone, ...args) {
  const result = spawnSync('git', ['-C', clone, ...args], { maxBuffer: 1 << 30 })
  if (result.status !== 0 || !existsSync(join(clone, '.git')))
    throw new Error(`${clone} is no clone of gladoffice/assets: ${result.stderr}`)
  return result.stdout.toString()
}

/** Refuses a clone whose files of `group` are not all committed */
function requireClean(clone, group) {
  const { sources } = SNAPSHOTS[group]
  const changed = cloneGit(
    clone,
    'status',
    '--porcelain',
    '--untracked-files=all',
    '--',
    ...sources,
  )
  if (changed) throw new Error(`${clone} has uncommitted changes:\n${changed.slice(0, 500)}`)
}

/** `assets:edit`: writable copies, of the clone's sources; of the pack's before the first save. */
export async function editSnapshot(root, lock, group, { clone, ...options }) {
  const state = snapshotState(root, lock, group)
  if (state === 'tracked') throw new Error(`${group} is still in git: edit its files in place`)
  if (state === 'edit' && !options.replace) throw new Error(`${group} is being edited already`)
  const { sources, generated } = SNAPSHOTS[group]
  const head = cloneGit(clone, 'rev-parse', 'HEAD').trim()
  await fetchSnapshot(root, lock, group, options)
  const store = await openStore(lock, group, options)
  const from = listFiles(clone, group, sources).length ? clone : store
  const edits = listFiles(from, group, sources)
  // a complete group is not read by the fetch, which only counts its files
  const edited = options.replace ? [] : editedFiles(root, group, options.cacheDir, [store])
  if (edited.length) throw new Error(`${group}: ${some(edited)}, ${NOT_OVERWRITTEN}`)
  writeStamp(root, group, lock.snapshots[group].pack, 'copying')
  for (const rel of listFiles(root, group)) rmSync(join(root, rel))
  for (const rel of edits) placeFile(join(from, rel), join(root, rel), { link: false })
  for (const rel of listFiles(store, group, generated))
    placeFile(join(store, rel), join(root, rel), { link: false })
  writeStamp(root, group, from === clone ? `edit ${head}` : 'edit')
}

/** Files committed in the clone since the edit began that this checkout still has as they were */
function undoneBySaving(root, group, clone) {
  const began = readStamp(root, group)[1]
  if (!began) return []
  const { sources } = SNAPSHOTS[group]
  const since = cloneGit(
    clone,
    'diff',
    '--no-renames',
    '--name-only',
    '-z',
    began,
    'HEAD',
    '--',
    ...sources,
  )
  return since
    .split('\0')
    .filter(Boolean)
    .filter((rel) => {
      const old = spawnSync('git', ['-C', clone, 'show', `${began}:${rel}`], { maxBuffer: 1 << 30 })
      const here = join(root, rel)
      return old.status === 0
        ? existsSync(here) && old.stdout.equals(readFileSync(here))
        : !existsSync(here)
    })
}

/** `assets:save`: mirrors the group's sources into the clone, deletions too. */
export function saveSnapshot(root, lock, group, { clone, replace = false }) {
  const { sources } = SNAPSHOTS[group]
  if (!['edit', 'tracked'].includes(snapshotState(root, lock, group)))
    throw new Error(`${group} is not being edited: assets:edit ${group} first`)
  const files = listFiles(root, group, sources)
  if (!files.length) throw new Error(`No file of ${group} here: nothing to save`)
  if (replace) cloneGit(clone, 'status', '--porcelain')
  else {
    requireClean(clone, group)
    if (!readStamp(root, group)[1] && listFiles(clone, group, sources).length)
      throw new Error(
        `${clone} holds ${group} already, and nothing here says which commit this edit began from: compare the two, then assets:save ${group} --replace`,
      )
    const undone = undoneBySaving(root, group, clone)
    if (undone.length)
      throw new Error(
        `Saving would undo what was committed in ${clone} since the edit began: ${some(undone)}`,
      )
  }
  const ours = new Set(files)
  const deleted = listFiles(clone, group, sources).filter((rel) => !ours.has(rel))
  const written = files.filter((rel) => !sameContent(join(root, rel), join(clone, rel)))
  for (const rel of deleted) rmSync(join(clone, rel))
  for (const rel of written)
    placeFile(join(root, rel), join(clone, rel), { replace: true, link: false })
  return { written: written.length, deleted: deleted.length }
}

function run(root, ...args) {
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' })
  if (result.status !== 0) throw new Error(`node ${args.join(' ')} failed`)
}

/**
 * `assets:pack --snapshot`: packs the group as it is here into `<outDir>/<tag>/`, pins it in
 * `lock` and returns the pack's name. `generate` runs the group's generator first.
 */
export async function packSnapshot(
  root,
  lock,
  group,
  { tag, outDir, cacheDir, clone, generate = true },
) {
  const { sources, generate: script } = SNAPSHOTS[group]
  if (!['edit', 'tracked'].includes(snapshotState(root, lock, group)))
    throw new Error(`${group} is not being edited: nothing new to pack`)
  const old = lock.snapshots?.[group]
  if (old?.tag === tag) throw new Error(`Release tag ${tag} is already in packs.json; pick another`)
  const requireSaved = () => {
    const all = new Set([...listFiles(root, group, sources), ...listFiles(clone, group, sources)])
    const differ = [...all].filter((rel) => !sameContent(join(root, rel), join(clone, rel)))
    if (differ.length)
      throw new Error(
        `${clone} differs from this checkout: ${some(differ)}; assets:save and commit`,
      )
  }
  requireClean(clone, group)
  requireSaved()
  if (script && generate) {
    run(root, script)
    // the generator also updates assets/library.json, a source
    requireSaved()
  }
  const pictures = old && join(storePath(cacheDir, old.pack), PICTURES)
  if (pictures && existsSync(pictures))
    run(root, 'tools/check-picture-sites.mjs', '--previous', pictures)
  const pack = `${group}-${tag.replace(/^assets-/, '')}.tar.zst`
  const path = join(outDir, tag, pack)
  const files = listFiles(root, group)
  try {
    writeTar(
      `${path}.tar`,
      files.map((name) => ({ name, path: join(root, name) })),
    )
    const { ZSTD_c_compressionLevel, ZSTD_c_windowLog, ZSTD_c_checksumFlag } = zlib.constants
    await pipeline(
      createReadStream(`${path}.tar`),
      zlib.createZstdCompress({
        params: {
          [ZSTD_c_compressionLevel]: 10,
          // 128 MB, the most a decoder takes without being asked
          [ZSTD_c_windowLog]: 27,
          [ZSTD_c_checksumFlag]: 1,
        },
      }),
      createWriteStream(path),
    )
  } finally {
    rmSync(`${path}.tar`, { force: true })
  }
  lock.snapshots = {
    ...lock.snapshots,
    [group]: {
      pack,
      tag,
      bytes: statSync(path).size,
      sha256: sha256File(path),
      files: files.length,
      commit: cloneGit(clone, 'rev-parse', 'HEAD').trim(),
    },
  }
  return pack
}

/** `snapshots` of each checkout asked about: tools ask once per file, and packs.json is 11 MB */
const pins = new Map()

/** The group and repository-relative path of an absolute path in a pinned group, or null */
function pinnedPath(path, root) {
  const rel = relative(root, resolve(path)).replaceAll('\\', '/')
  const group = snapshotOf(rel)
  if (!group) return null
  if (!pins.has(root)) pins.set(root, readLock(root).snapshots ?? {})
  return pins.get(root)[group] ? { group, rel } : null
}

/**
 * Stops a tool about to add, delete or replace files of `path` while they are a fetched pack's.
 * A write in place needs no such call: the files are read-only.
 */
export function requireEditable(path, root = REPO_ROOT) {
  const found = pinnedPath(path, root)
  if (found && readStamp(root, found.group)[0] !== 'edit')
    throw new Error(
      `${found.rel} comes from the ${found.group} pack: run \`bun run assets:edit ${found.group}\` first`,
    )
}

/** Where git has the history of `path`: the clone for a pinned group with one, else here */
export function historyPath(path, root = REPO_ROOT, clone = assetsClone) {
  const found = pinnedPath(path, root)
  return found ? join(clone(), found.rel) : path
}

/** The bytes `path` had at the revision `ref`, or null when it was not there */
export function fileAt(ref, path, root = REPO_ROOT, clone = assetsClone) {
  const there = historyPath(path, root, clone)
  const args = ['-C', dirname(there), 'show', `${ref}:./${basename(there)}`]
  const result = spawnSync('git', args, { maxBuffer: 1 << 30 })
  return result.status === 0 ? result.stdout : null
}
