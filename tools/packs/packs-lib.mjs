// SPDX-License-Identifier: Apache-2.0
/**
 * Large binaries kept out of git (docs/spec/architecture.md, Large files outside
 * git): the template pictures (packages/templates/assets/img/), the hosted
 * fonts (packages/fonts/hosted/), the model library's files
 * (packages/model-library/files/) and the SVG asset library (apps/svg/library/), every
 * file of these folders. They live in
 * uncompressed tar packs attached to GitHub releases; packs.json at the
 * repository root, in git, pins every such file to its SHA-256, size and pack.
 * Packs are append-only: a new or changed file goes into a new pack under a new
 * release tag, so a commit always names exactly the bytes it builds with.
 *
 * The tar writer is our own (ustar, sorted entries, zero mtime and owner), so the
 * same files always give the same pack bytes on every platform, and a pack lost
 * before upload can be rebuilt from the files it pins.
 *
 * Disk: a machine's clones and worktrees would each hold a full copy of the files
 * (5 to 24 GB). `fetchPacks` with `share` extracts each pack once into a read-only
 * store in the machine's cache and hard-links the files into the checkout, copying
 * only where a link is impossible (another volume, a file system without links).
 * The linked files are one inode: never edit them in place.
 */
import { createHash, randomUUID } from 'node:crypto'
import {
  chmodSync,
  closeSync,
  constants,
  copyFileSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { isOptional } from './optional.mjs'

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const LOCK_NAME = 'packs.json'
/** Bytes per pack: a release asset must stay under 2 GiB */
const PACK_LIMIT = 1_500_000_000

/** The packed folders, by group, in pack order */
export const FOLDERS = {
  img: 'packages/templates/assets/img/',
  fonts: 'packages/fonts/hosted/',
  // the model library's GLBs and thumbnails (docs/spec/scene3d.md, Model library)
  models: 'packages/model-library/files/',
  // the SVG asset library (docs/spec/svg-asset-library.md, 14. Import into the library)
  'svg-library': 'apps/svg/library/',
  // offline speech: the model, voices and G2P data (docs/spec/tts.md, 6. Files on use)
  tts: 'packages/tts/files/',
  // speech to text: the Whisper and VAD models, gzipped (docs/spec/stt.md, 3)
  stt: 'packages/stt/files/',
  // translation on the device: the engine and its models, gzipped (docs/spec/translate-offline.md)
  translate: 'packages/translate/files/',
  // the image editor's AI fill model (docs/spec/image-editor.md, Content-aware fill, AI mode)
  inpaint: 'packages/cutout/inpaint/',
  // the image editor's Colorize model (docs/spec/image-editor.md, Colorize)
  colorize: 'packages/cutout/colorize/',
  // the image editor's Smart Denoise model (docs/spec/image-editor.md, Smart Denoise)
  denoise: 'packages/cutout/denoise/',
  // the desktop app's larger models (docs/spec/desktop.md, Larger AI models)
  larger: 'packages/cutout/larger/',
  // the video templates' posters and hover clips (docs/spec/architecture.md, Templates,
  // Motion previews)
  motion: 'packages/templates/assets/motion/',
  // the classical MusicXML scores (docs/spec/music-library.md, MusicXML pack)
  'music-scores': 'packages/music-library/library/scores/',
  // the maps' Natural Earth data (docs/spec/map-element.md, 1)
  geo: 'packages/geo/files/',
  // the desktop app's spelling dictionaries, served from the font site's dict/
  // (docs/spec/desktop-electron.md, Spelling in the documents editor)
  dict: 'packages/fonts/dict/',
  // the PDF editor's fonts and OCR data
  pdf: 'apps/pdf/assets/',
}
const GROUPS = Object.keys(FOLDERS)
/** The groups packs.json speaks for: `pdf` is in git until its first files are pinned */
const pinnedGroups = (lock) =>
  GROUPS.filter((g) => g !== 'pdf' || Object.keys(lock.files).some((rel) => groupOf(rel) === g))
/** Every group, in pack order */
export const GROUP_NAMES = GROUPS
/** Groups whose files may be missing (optional.mjs) */
export const OPTIONAL_GROUPS = GROUPS.filter((group) => isOptional(FOLDERS[group]))

/**
 * The groups `fetch --only <group>` names: every group without it.
 */
export function groupsOption(only) {
  if (!only) return GROUPS
  if (!GROUPS.includes(only)) throw new Error(`--only takes ${GROUPS.join(' or ')}, not ${only}`)
  return [only]
}

/** The group of a repository-relative path, or null when git keeps it */
export function groupOf(rel) {
  for (const group of GROUPS) if (rel.startsWith(FOLDERS[group])) return group
  return null
}

const BLOCK = 512
const CHUNK = 8 * 1024 * 1024
/** The cache folder that holds each pack's files, extracted once (see `fetchPacks`, `share`) */
const STORE_DIR = 'extracted'

/** The lock file, or an empty one */
export function readLock(root, repo = 'gladoffice/assets') {
  const path = join(root, LOCK_NAME)
  if (!existsSync(path)) return { version: 1, repo, packs: {}, files: {} }
  return JSON.parse(readFileSync(path, 'utf8'))
}

/** One pack and one file per line, keys sorted: diffs stay readable */
export function formatLock(lock) {
  const rows = (obj) =>
    Object.keys(obj)
      .sort()
      .map((k) => `    ${JSON.stringify(k)}: ${JSON.stringify(obj[k])}`)
      .join(',\n')
  return (
    '{\n' +
    `  "version": ${lock.version},\n` +
    `  "repo": ${JSON.stringify(lock.repo)},\n` +
    `  "packs": {\n${rows(lock.packs)}\n  },\n` +
    (lock.snapshots ? `  "snapshots": {\n${rows(lock.snapshots)}\n  },\n` : '') +
    `  "files": {\n${rows(lock.files)}\n  }\n` +
    '}\n'
  )
}

export function writeLock(root, lock) {
  writeFileSync(join(root, LOCK_NAME), formatLock(lock))
}

/** Files of the packed folders on disk, repository-relative, sorted */
export function managedOnDisk(root) {
  const out = []
  const walk = (dir, rel) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = `${rel}${entry.name}`
      if (entry.isDirectory()) walk(join(dir, entry.name), `${path}/`)
      // `.part`: a download or extraction cut short
      else if (entry.isFile() && !entry.name.endsWith('.part')) out.push(path)
    }
  }
  for (const folder of Object.values(FOLDERS))
    if (existsSync(join(root, folder))) walk(join(root, folder), folder)
  return out.sort()
}

export function sha256File(path) {
  const hash = createHash('sha256')
  const fd = openSync(path, 'r')
  const buf = Buffer.allocUnsafe(CHUNK)
  try {
    for (let n; (n = readSync(fd, buf, 0, CHUNK, null)) > 0;) hash.update(buf.subarray(0, n))
  } finally {
    closeSync(fd)
  }
  return hash.digest('hex')
}

/**
 * Compares the disk with the lock. `unpacked`: on disk, not in the lock (a new
 * picture). `changed`: on disk with other bytes than the lock pins. `missing`: in
 * the lock, not on disk (not fetched yet), except files of an optional group, which
 * are `optionalMissing`. With `hash: false` only names are compared.
 */
export function status(root, lock, { hash = true, groups = pinnedGroups(lock) } = {}) {
  const onDisk = managedOnDisk(root).filter((rel) =>
    groups.includes(/** @type {string} */ (groupOf(rel))),
  )
  const unpacked = []
  const changed = []
  for (const rel of onDisk) {
    const pinned = lock.files[rel]
    if (!pinned) unpacked.push(rel)
    else if (hash) {
      const path = join(root, rel)
      if (statSync(path).size !== pinned[1] || sha256File(path) !== pinned[0]) changed.push(rel)
    }
  }
  const present = new Set(onDisk)
  const absent = Object.keys(lock.files)
    .filter((rel) => groups.includes(/** @type {string} */ (groupOf(rel))) && !present.has(rel))
    .sort()
  const optional = (rel) => OPTIONAL_GROUPS.includes(/** @type {string} */ (groupOf(rel)))
  const missing = absent.filter((rel) => !optional(rel))
  const optionalMissing = absent.filter(optional)
  return { unpacked, changed, missing, optionalMissing }
}

function octal(value, width) {
  return value.toString(8).padStart(width - 1, '0') + '\0'
}

/**
 * Splits a path into ustar's name (100 bytes) and prefix (155 bytes) fields, at a
 * slash, for paths longer than the name field.
 */
function splitName(path) {
  if (Buffer.byteLength(path) <= 100) return ['', path]
  for (let i = path.indexOf('/'); i > 0; i = path.indexOf('/', i + 1)) {
    const prefix = path.slice(0, i)
    if (Buffer.byteLength(prefix) <= 155 && Buffer.byteLength(path.slice(i + 1)) <= 100)
      return [prefix, path.slice(i + 1)]
  }
  throw new Error(`Pack entry name too long: ${path}`)
}

/** A ustar header with fixed mode, owner and mtime */
function header(path, size) {
  const [prefix, name] = splitName(path)
  const h = Buffer.alloc(BLOCK)
  h.write(name, 0)
  h.write(prefix, 345)
  h.write(octal(0o644, 8), 100)
  h.write(octal(0, 8), 108)
  h.write(octal(0, 8), 116)
  h.write(octal(size, 12), 124)
  h.write(octal(0, 12), 136)
  h.write('        ', 148)
  h.write('0', 156)
  h.write('ustar\0', 257)
  h.write('00', 263)
  let sum = 0
  for (const byte of h) sum += byte
  h.write(octal(sum, 7) + ' ', 148)
  return h
}

/**
 * Writes `entries` ({ name, path }) as a tar in the given order. Returns the
 * pack's size and SHA-256 and each entry's.
 */
export function writeTar(outPath, entries) {
  mkdirSync(dirname(outPath), { recursive: true })
  const tmp = `${outPath}.part`
  const out = openSync(tmp, 'w')
  const packHash = createHash('sha256')
  const buf = Buffer.allocUnsafe(CHUNK)
  let bytes = 0
  const put = (chunk) => {
    writeSync(out, chunk)
    packHash.update(chunk)
    bytes += chunk.length
  }
  const files = {}
  try {
    for (const { name, path } of entries) {
      const size = statSync(path).size
      put(header(name, size))
      const fileHash = createHash('sha256')
      const fd = openSync(path, 'r')
      let left = size
      try {
        while (left > 0) {
          const n = readSync(fd, buf, 0, Math.min(CHUNK, left), null)
          if (n <= 0) throw new Error(`${path} shrank while packing`)
          put(buf.subarray(0, n))
          fileHash.update(buf.subarray(0, n))
          left -= n
        }
      } finally {
        closeSync(fd)
      }
      if (size % BLOCK) put(Buffer.alloc(BLOCK - (size % BLOCK)))
      files[name] = [fileHash.digest('hex'), size]
    }
    put(Buffer.alloc(BLOCK * 2))
  } finally {
    closeSync(out)
  }
  renameSync(tmp, outPath)
  return { bytes, sha256: packHash.digest('hex'), files }
}

/**
 * Extracts the entries of `tarPath` that `want` maps to a destination path,
 * checking each against its pinned [sha256, size]. A file is written beside its
 * destination and renamed into place only when it matches. Returns the names written.
 * A target without a sha256 is not checked: the caller checked the whole pack.
 * @param {string} tarPath
 * @param {{ get(name: string): { dest: string, sha256?: string, size?: number } | undefined }} want
 */
export function extractTar(tarPath, want) {
  const fd = openSync(tarPath, 'r')
  const head = Buffer.alloc(BLOCK)
  const buf = Buffer.allocUnsafe(CHUNK)
  const written = []
  let pos = 0
  try {
    for (;;) {
      if (readSync(fd, head, 0, BLOCK, pos) < BLOCK) throw new Error(`${tarPath}: truncated`)
      pos += BLOCK
      if (head.every((b) => b === 0)) break
      const field = (at, length) => head.toString('utf8', at, at + length).replace(/\0.*$/s, '')
      const prefix = field(345, 155)
      const name = prefix ? `${prefix}/${field(0, 100)}` : field(0, 100)
      const size = parseInt(head.toString('ascii', 124, 136).replace(/\0.*$/s, '').trim(), 8)
      const target = want.get(name)
      if (target) {
        const tmp = `${target.dest}.part`
        mkdirSync(dirname(tmp), { recursive: true })
        const out = openSync(tmp, 'w')
        const hash = createHash('sha256')
        let left = size
        let at = pos
        try {
          while (left > 0) {
            const n = readSync(fd, buf, 0, Math.min(CHUNK, left), at)
            if (n <= 0) throw new Error(`${tarPath}: truncated in ${name}`)
            writeSync(out, buf, 0, n)
            hash.update(buf.subarray(0, n))
            left -= n
            at += n
          }
        } finally {
          closeSync(out)
        }
        const sha = hash.digest('hex')
        if (target.sha256 && (sha !== target.sha256 || size !== target.size)) {
          rmSync(tmp, { force: true })
          throw new Error(`${name} in ${tarPath} does not match packs.json`)
        }
        renameSync(tmp, target.dest)
        written.push(name)
      }
      pos += Math.ceil(size / BLOCK) * BLOCK
    }
  } finally {
    closeSync(fd)
  }
  return written
}

/** Where the machine cache keeps the files of pack `name`, extracted once */
export function storePath(cacheDir, name) {
  return join(cacheDir, STORE_DIR, name.replace(/\.tar(\.zst)?$/, ''))
}

/** Whether two paths are one file (same device and inode) */
export function sameFile(a, b) {
  const x = statSync(a, { bigint: true })
  const y = statSync(b, { bigint: true })
  return x.dev === y.dev && x.ino === y.ino && x.ino !== 0n
}

/**
 * Puts the pinned file `src` at `dest`: a hard link, or a copy where linking fails
 * (another volume: EXDEV, a file system without links, too many links). An existing
 * `dest` holding other bytes is refused unless `replace`; with it, the old entry is
 * replaced by a new one (the rename never writes through a link, so the shared
 * file stays as pinned). Returns 'link', 'copy' or 'present' (already the same bytes).
 * With `link: false` it only copies.
 */
export function placeFile(src, dest, { replace = false, link = true } = {}) {
  if (lstatSafe(dest)) {
    if (sameFile(src, dest)) return 'present'
    const same = statSync(src).size === statSync(dest).size && sha256File(src) === sha256File(dest)
    if (!replace) {
      if (same) return 'present'
      throw new Error(
        `${dest} exists with other bytes than the pinned file; not overwritten (fetch --replace takes the pin)`,
      )
    }
  }
  mkdirSync(dirname(dest), { recursive: true })
  const tmp = `${dest}.part`
  rmSync(tmp, { force: true })
  let how = 'copy'
  if (link)
    try {
      linkSync(src, tmp)
      how = 'link'
    } catch {
      // fall back to a copy
    }
  if (how === 'copy') {
    // the copy is the checkout's own file: writable, unlike the read-only store file
    copyFileSync(src, tmp, constants.COPYFILE_FICLONE)
    chmodSync(tmp, 0o644)
  }
  renameSync(tmp, dest)
  return how
}

function lstatSafe(path) {
  try {
    return lstatSync(path)
  } catch {
    return null
  }
}

/** Whether `store` holds every file `entries` ([rel, [sha256, size]]) names, at its pinned size */
function storeComplete(store, entries) {
  return entries.every(([rel, [, size]]) => {
    const stat = lstatSafe(join(store, rel))
    return stat?.isFile() && stat.size === size
  })
}

/**
 * Extracts the files `entries` of `tarPath` into `store`, each checked against its
 * pin, made read-only (the checkouts link to them), and renamed into place as a whole:
 * a store that exists is complete. A run that loses the race to another one keeps its
 * store.
 */
function buildStore(tarPath, store, entries) {
  const tmp = `${store}.part-${process.pid}`
  rmSync(tmp, { recursive: true, force: true })
  try {
    const want = new Map(
      entries.map(([rel, [sha256, size]]) => [rel, { dest: join(tmp, rel), sha256, size }]),
    )
    const written = extractTar(tarPath, want)
    if (written.length !== want.size) {
      const absent = [...want.keys()].filter((rel) => !written.includes(rel))
      throw new Error(`${tarPath} lacks ${absent.slice(0, 3).join(', ')}`)
    }
    for (const { dest } of want.values()) chmodSync(dest, 0o444)
    mkdirSync(dirname(store), { recursive: true })
    try {
      renameSync(tmp, store)
    } catch (error) {
      if (!existsSync(store)) throw error
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

/** Splits sorted entries ({ name, size }) into runs of at most `limit` tar bytes */
export function planPacks(entries, limit = PACK_LIMIT) {
  const packs = []
  let current = []
  let bytes = BLOCK * 2
  for (const entry of entries) {
    const cost = BLOCK + Math.ceil(entry.size / BLOCK) * BLOCK
    if (current.length && bytes + cost > limit) {
      packs.push(current)
      current = []
      bytes = BLOCK * 2
    }
    current.push(entry)
    bytes += cost
  }
  if (current.length) packs.push(current)
  return packs
}

/**
 * Packs every unpacked or changed file into new packs under `outDir/<tag>/` and
 * pins them in the lock. Returns the new packs' names; [] when all is packed.
 */
export function pack(root, lock, { outDir, tag, limit = PACK_LIMIT, groups = undefined }) {
  const { unpacked, changed } = status(root, lock, { groups })
  const todo = [...unpacked, ...changed].sort()
  if (!todo.length) return []
  if (Object.values(lock.packs).some((p) => p.tag === tag))
    throw new Error(`Release tag ${tag} is already in packs.json; pick another`)
  const made = []
  for (const group of GROUPS) {
    const entries = todo
      .filter((rel) => groupOf(rel) === group)
      .map((rel) => ({ name: rel, size: statSync(join(root, rel)).size }))
    planPacks(entries, limit).forEach((run, i) => {
      const name = `${group}-${tag.replace(/^assets-/, '')}-${String(i + 1).padStart(2, '0')}.tar`
      const result = writeTar(
        join(outDir, tag, name),
        run.map((e) => ({ name: e.name, path: join(root, e.name) })),
      )
      lock.packs[name] = { tag, bytes: result.bytes, sha256: result.sha256 }
      for (const [rel, [sha, size]] of Object.entries(result.files))
        lock.files[rel] = [sha, size, name]
      made.push(name)
    })
  }
  return made
}

/**
 * Writes pack `name` again from the files pinned to it, for a pack lost before
 * upload. The tar is deterministic, so the result must have the pinned SHA-256.
 */
export function rebuildPack(root, lock, name, outDir) {
  const { tag, sha256 } = lock.packs[name]
  const entries = Object.keys(lock.files)
    .filter((rel) => lock.files[rel][2] === name)
    .sort()
    .map((rel) => ({ name: rel, path: join(root, rel) }))
  for (const { name: rel, path } of entries)
    if (!existsSync(path) || sha256File(path) !== lock.files[rel][0])
      throw new Error(`Cannot rebuild ${name}: ${rel} is missing or changed`)
  const dest = join(outDir, tag, name)
  const result = writeTar(dest, entries)
  if (result.sha256 !== sha256) {
    rmSync(dest, { force: true })
    throw new Error(`Cannot rebuild ${name}: it held files no longer pinned to it`)
  }
  return dest
}

/**
 * Unpins the named files, deleted on purpose. Only named ones: in a clone that
 * has not fetched, every picture is missing from disk.
 */
export function prune(root, lock, paths) {
  for (const rel of paths) {
    if (!lock.files[rel]) throw new Error(`${rel} is not pinned in packs.json`)
    if (existsSync(join(root, rel))) throw new Error(`${rel} is still on disk; delete it first`)
  }
  for (const rel of paths) delete lock.files[rel]
  const used = new Set(Object.values(lock.files).map((f) => f[2]))
  return { files: paths, unusedPacks: Object.keys(lock.packs).filter((p) => !used.has(p)) }
}

export const defaultSource = (lock) => `https://github.com/${lock.repo}/releases/download`

/**
 * Where a machine keeps the packs it fetched, shared by its clones and worktrees so
 * a new worktree extracts them without downloading again: GLADOFFICE_PACKS_CACHE, or
 * the platform's user cache folder.
 */
export function userCacheDir(env = process.env, platform = process.platform) {
  if (env.GLADOFFICE_PACKS_CACHE) return resolve(env.GLADOFFICE_PACKS_CACHE)
  const base =
    platform === 'win32'
      ? env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
      : platform === 'darwin'
        ? join(homedir(), 'Library', 'Caches')
        : env.XDG_CACHE_HOME || join(homedir(), '.cache')
  return join(base, 'gladoffice', 'packs')
}

/**
 * A pack its source does not have (a 404, no such release asset or local file): only this
 * lets an optional pack be skipped as not published yet. A failed or damaged download of a
 * published one must stop the fetch, or a release build ships without its feature.
 */
const notPublished = (message) => Object.assign(new Error(message), { notPublished: true })

/**
 * Brings a pack to `dest`: from a local directory laid out like the release
 * downloads (`<dir>/<tag>/<name>`), or over HTTPS. With a token and a GitHub
 * source, the release API is used, which also serves private repositories.
 */
export async function obtainPack(
  source,
  lock,
  name,
  dest,
  {
    token,
    log,
    retryMs = 0,
  } = /** @type {{ token?: string, log?: (line: string) => void, retryMs?: number }} */ ({}),
) {
  const { tag, sha256, bytes } = lock.packs[name]
  mkdirSync(dirname(dest), { recursive: true })
  if (!/^https?:\/\//.test(source)) {
    const from = join(source, tag, name)
    if (!existsSync(from)) throw notPublished(`Pack ${name} is not in ${source}`)
    if (statSync(from).size !== bytes || sha256File(from) !== sha256)
      throw new Error(`Pack ${from} does not match packs.json`)
    return from
  }
  const base = source.replace(/\/+$/, '')
  let url = `${base}/${tag}/${name}`
  /** @type {Record<string, string>} */
  const headers = {}
  // the release API listing the asset proves it published: a 404 for it after that is a failure
  let listed = false
  if (token && base === defaultSource(lock)) {
    const api = `https://api.github.com/repos/${lock.repo}/releases/tags/${tag}`
    const auth = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' }
    const res = await fetch(api, { headers: auth })
    if (res.status === 404) throw notPublished(`Release ${tag}: HTTP 404`)
    if (!res.ok) throw new Error(`Release ${tag}: HTTP ${res.status}`)
    const asset = (await res.json()).assets?.find((a) => a.name === name)
    if (!asset) throw notPublished(`Release ${tag} has no ${name}; was it uploaded?`)
    url = asset.url
    listed = true
    Object.assign(headers, { Authorization: `Bearer ${token}`, Accept: 'application/octet-stream' })
  }
  await retried(() => download(url, dest, { headers, listed, sha256, bytes }), retryMs, log)
  return dest
}

/** Three tries: one dropped connection among a run's hundreds of downloads must not fail it */
async function retried(run, retryMs, log) {
  for (let attempt = 1; ; attempt++)
    try {
      return await run()
    } catch (thrown) {
      const error = /** @type {Error & { notPublished?: boolean, cause?: Error }} */ (thrown)
      if (attempt === 3 || error.notPublished) throw error
      // undici says only "fetch failed" or "terminated"; its cause names the reason
      const why = error.cause?.message ? `${error.message} (${error.cause.message})` : error.message
      log?.(`${why}; trying again`)
      await wait(attempt * retryMs)
    }
}

async function download(url, dest, { headers, listed, sha256, bytes }) {
  const res = await fetch(url, { headers, redirect: 'follow' })
  if (res.status === 404 && !listed) throw notPublished(`${url}: HTTP 404`)
  if (!res.ok || !res.body) throw new Error(`${url}: HTTP ${res.status}`)
  // its own name: the hash is that of the stream, so another worktree's fetch of the same pack
  // must not write into this file
  const tmp = `${dest}.${randomUUID()}.part`
  const out = openSync(tmp, 'w')
  const hash = createHash('sha256')
  let got = 0
  try {
    for await (const chunk of res.body) {
      writeSync(out, chunk)
      hash.update(chunk)
      got += chunk.length
    }
  } finally {
    closeSync(out)
    if (got !== bytes) rmSync(tmp, { force: true })
  }
  if (got !== bytes || hash.digest('hex') !== sha256) {
    rmSync(tmp, { force: true })
    throw new Error(`${url} does not match packs.json`)
  }
  renameSync(tmp, dest)
}

/**
 * Fetches the pinned files of `groups` that are not on disk. A file on disk whose
 * bytes differ from the pin is kept (a local edit; see `status`) unless `replace`
 * is set (after pulling a regenerated picture). Packs are read and deleted from
 * `cacheDir`, or with `keep` kept there and reused (the machine's shared cache). With
 * `share` each pack is extracted once into `<cacheDir>/extracted/<pack>/`, read-only
 * and checked against the pins, and the checkout's files are hard links to it (`placeFile`),
 * so any number of worktrees cost no further disk; a store that exists serves a fetch
 * without the pack. A pack of an optional group that its source does not have is skipped,
 * not an error: it is not published yet (`notPublished`). Returns { packs, files } fetched and `unpublished`, the
 * optional packs skipped. `retryMs` is the pause before a download's second try, doubled before
 * the third.
 * @param {string} root
 * @param {{ files: Record<string, [string, number, string]>, packs: Record<string, { tag: string, bytes: number, sha256: string }>, repo: string }} lock
 * @param {{ source: string, groups?: string[], cacheDir: string, token?: string, replace?: boolean, keep?: boolean, share?: boolean, retryMs?: number, log?: (line: string) => void }} options
 */
export async function fetchPacks(
  root,
  lock,
  {
    source,
    groups = GROUPS,
    cacheDir,
    token,
    replace = false,
    keep = false,
    share = false,
    retryMs = 2_000,
    log,
  },
) {
  const present = new Set(managedOnDisk(root))
  const current = (rel, sha256, size) => {
    const path = join(root, rel)
    return statSync(path).size === size && sha256File(path) === sha256
  }
  const byPack = new Map()
  for (const [rel, [sha256, size, packName]] of Object.entries(lock.files)) {
    if (!groups.includes(/** @type {string} */ (groupOf(rel)))) continue
    if (present.has(rel) && (!replace || current(rel, sha256, size))) continue
    if (!byPack.has(packName)) byPack.set(packName, new Map())
    byPack.get(packName).set(rel, { dest: join(root, rel), sha256, size })
  }
  let files = 0
  let packs = 0
  const unpublished = []
  /** Links (or copies) the wanted files from the pack's store; says how many were copied */
  const fromStore = (name, store, want) => {
    let copied = 0
    for (const [rel, target] of want)
      if (placeFile(join(store, rel), target.dest, { replace }) === 'copy') copied++
    log?.(
      `${name}: ${want.size} file(s), ${want.size - copied} linked` +
        (copied ? `, ${copied} copied (no hard link possible)` : ''),
    )
    files += want.size
    packs++
  }
  for (const [name, want] of [...byPack].sort(([a], [b]) => a.localeCompare(b))) {
    const store = storePath(cacheDir, name)
    /** every file the lock pins to this pack: the store holds all of them, once */
    const pinned = () => Object.entries(lock.files).filter(([, pin]) => pin[2] === name)
    if (share && storeComplete(store, pinned())) {
      fromStore(name, store, want)
      continue
    }
    const dest = join(cacheDir, name)
    const { bytes, sha256 } = lock.packs[name]
    const cached =
      keep && existsSync(dest) && statSync(dest).size === bytes && sha256File(dest) === sha256
    const optional = [...want.keys()].every((rel) =>
      OPTIONAL_GROUPS.includes(/** @type {string} */ (groupOf(rel))),
    )
    let path = dest
    if (!cached)
      try {
        path = await obtainPack(source, lock, name, dest, { token, log, retryMs })
      } catch (error) {
        if (!optional || !(/** @type {{ notPublished?: boolean }} */ (error)?.notPublished))
          throw error
        unpublished.push(name)
        log?.(
          `${name}: not published yet, ${want.size} file(s) left out; give a local copy with --from <dir> (<dir>/${lock.packs[name].tag}/${name})`,
        )
        continue
      }
    if (share) {
      // a damaged store (a file removed) is built again; the tar stays where it was
      rmSync(store, { recursive: true, force: true })
      try {
        buildStore(path, store, pinned())
      } finally {
        if (path === dest && !keep) rmSync(dest, { force: true })
      }
      fromStore(name, store, want)
      continue
    }
    log?.(`${name}: ${want.size} file(s)`)
    packs++
    if (keep && path !== dest) {
      // a pack read from a local mirror: keep a copy like a downloaded one
      copyFileSync(path, dest)
      path = dest
    }
    try {
      const written = extractTar(path, want)
      if (written.length !== want.size) {
        const absent = [...want.keys()].filter((rel) => !written.includes(rel))
        throw new Error(`${name} lacks ${absent.slice(0, 3).join(', ')}`)
      }
      files += written.length
    } finally {
      if (path === dest && !keep) rmSync(dest, { force: true })
    }
  }
  return { packs, files, unpublished }
}
