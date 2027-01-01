#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Template pictures and hosted fonts outside git (docs/spec/architecture.md, Large
 * files outside git). Run from anywhere; paths are relative to the repository root.
 *
 *   node tools/packs/packs.mjs fetch [--replace] [--from <url|dir>] [--group <g,...>] [--only <g>] [--copy] [--no-cache]
 *       Fetches the files packs.json pins that are not on disk: the template
 *       pictures, the hosted fonts and the model library's files (only the named
 *       groups with --group: img, fonts, models, svg-library, tts, stt, translate, inpaint, colorize, denoise, larger, motion, geo; --only names one). A pack of an optional group
 *       (optional.mjs) that its source does not have (a 404, no release asset, no
 *       local file) is not published yet: one line says so and the fetch goes on; a
 *       failed or damaged download of one stops it, as for any other pack. --replace also replaces files whose bytes differ from their pin (after
 *       pulling a regenerated file; local edits are lost). --from (or
 *       GLADOFFICE_ASSET_PACKS) names a mirror: a URL or a directory laid out like
 *       the release downloads, <from>/<tag>/<pack>. The packs stay in the machine's
 *       cache (userCacheDir: GLADOFFICE_PACKS_CACHE, or e.g. ~/.cache/gladoffice/packs),
 *       so other clones and worktrees reuse them; delete it freely. --no-cache keeps none:
 *       each pack is deleted once its files are copied out (CI: half the disk space).
 *       A failed, cut or damaged download is tried three times.
 *       In the machine's cache each pack is also extracted once, read-only, into
 *       <cache>/extracted/<pack>/, and the fetched files are hard links to it (copies
 *       where linking fails, e.g. another volume), so worktrees share their bytes and
 *       cost no disk. The linked files must never be edited in place; --replace swaps a
 *       file for a fresh link. --copy (and --no-cache) copy instead of linking.
 *       The snapshot groups `templates` and `music` (snapshots.mjs) are fetched first and whole;
 *       a file of theirs changed here stops the fetch without --replace.
 *   node tools/packs/packs.mjs edit <templates|music> [--replace]
 *       Puts writable copies in place of a snapshot group's read-only links: of the clone of
 *       gladoffice/assets (GLADOFFICE_ASSETS_CLONE, or ../assets beside the main checkout).
 *       --replace starts again and loses the edits here.
 *   node tools/packs/packs.mjs save <templates|music> [--replace]
 *       Mirrors the edited files into that clone, to review and commit there. --replace also
 *       overwrites changes made in the clone meanwhile.
 *   node tools/packs/packs.mjs status
 *       Lists files not in packs.json, changed since packed, or not fetched.
 *   node tools/packs/packs.mjs hint
 *       After `bun install`: says when pictures or fonts are not fetched. Never fails.
 *   node tools/packs/packs.mjs pack [--tag assets-YYYYMMDD] [--group <g,...> | --snapshot <g>]
 *       Packs new and changed files (of the named groups) into new packs under <out>/<tag>/ and
 *       pins them in packs.json. <out> is GLADOFFICE_PACKS_OUT or .cache/packs-out.
 *       Upload the packs before pushing the commit. --snapshot packs a whole snapshot group,
 *       and puts links to the new pack in place of the edited copies.
 *   node tools/packs/packs.mjs prune <path>...
 *       Unpins files deleted on purpose (repository-relative paths).
 *   node tools/packs/packs.mjs upload [--run]
 *       Prints (with --run, runs) the `gh` commands that upload the packs in <out>
 *       to their releases; a pack missing from <out> is rebuilt from its files.
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  GROUP_NAMES,
  REPO_ROOT,
  defaultSource,
  fetchPacks,
  groupsOption,
  pack,
  prune,
  readLock,
  rebuildPack,
  status,
  userCacheDir,
  writeLock,
} from './packs-lib.mjs'
import {
  SNAPSHOT_GROUPS,
  assetsClone,
  editSnapshot,
  editedFiles,
  fetchSnapshot,
  packSnapshot,
  saveSnapshot,
  snapshotState,
} from './snapshots.mjs'

const root = REPO_ROOT
const [command, ...rest] = process.argv.slice(2)
const flag = (name) => rest.includes(name)
const option = (name, fallback) => {
  const i = rest.indexOf(name)
  return i >= 0 && rest[i + 1] ? rest[i + 1] : fallback
}
const outDir = resolve(process.env.GLADOFFICE_PACKS_OUT || join(root, '.cache', 'packs-out'))
const today = new Date().toISOString().slice(0, 10).replaceAll('-', '')

function fail(message) {
  console.error(message)
  process.exit(1)
}

// `hint` reads it itself: a broken packs.json must not fail an install
const lock = command === 'hint' ? null : readLock(root)

const noCache = flag('--no-cache')
/** what fetching takes, with the packs from `source` */
const fetchOptions = (source) => ({
  source,
  cacheDir: noCache ? join(root, '.cache', 'packs') : userCacheDir(),
  keep: !noCache,
  share: !noCache && !flag('--copy'),
  token: process.env.GITHUB_TOKEN || process.env.GH_TOKEN,
  replace: flag('--replace'),
  log: (line) => console.log(line),
})
const remote = () => option('--from', process.env.GLADOFFICE_ASSET_PACKS || defaultSource(lock))

function snapshotGroup(name) {
  if (!SNAPSHOT_GROUPS.includes(name)) fail(`Name a snapshot group: ${SNAPSHOT_GROUPS.join(', ')}`)
  return name
}

if (command === 'fetch') {
  const all = [...GROUP_NAMES, ...SNAPSHOT_GROUPS]
  const only = option('--only', '')
  const groups = option('--group', '')
    ? option('--group', '').split(',')
    : SNAPSHOT_GROUPS.includes(only)
      ? [only]
      : only
        ? groupsOption(only)
        : all
  for (const group of groups)
    if (!all.includes(group)) fail(`Unknown group ${group}: ${all.join(', ')}`)
  try {
    const options = fetchOptions(remote())
    // first: unpacking takes twice their size for a moment, and the pictures fill a CI disk
    let snapshotFiles = 0
    for (const group of SNAPSHOT_GROUPS)
      if (groups.includes(group)) snapshotFiles += await fetchSnapshot(root, lock, group, options)
    const { packs, files, unpublished } = await fetchPacks(root, lock, {
      ...options,
      groups: groups.filter((group) => GROUP_NAMES.includes(group)),
    })
    if (snapshotFiles) console.log(`Placed ${snapshotFiles} file(s) of the snapshot packs.`)
    console.log(
      files
        ? `Fetched ${files} file(s) from ${packs} pack(s).`
        : unpublished.length
          ? 'Nothing else to fetch.'
          : 'All files are present.',
    )
  } catch (error) {
    fail(`Fetching packed files failed: ${error.message}`)
  }
} else if (command === 'status') {
  const { unpacked, changed, missing, optionalMissing } = status(root, lock)
  const show = (label, list) =>
    list.length && console.log(`${label} (${list.length}):\n  ${list.slice(0, 20).join('\n  ')}`)
  show('Not in packs.json, run `pack`', unpacked)
  show('Changed since packed: `pack` keeps your edit, `fetch --replace` takes the pin', changed)
  show('Not fetched, run `fetch`', missing)
  if (optionalMissing.length)
    console.log(
      `${optionalMissing.length} file(s) of a pack not published yet are not fetched (optional; \`fetch --from <dir>\` takes a local copy).`,
    )
  let edits = unpacked.length + changed.length
  let stale = missing.length
  for (const group of SNAPSHOT_GROUPS) {
    const state = snapshotState(root, lock, group)
    if (state === 'tracked') continue
    const edited = state === 'edit' ? [] : editedFiles(root, group, userCacheDir())
    show(`Changed in ${group} without \`edit ${group}\`; \`fetch --replace\` drops it`, edited)
    if (state !== 'ok')
      console.log(`${group}: ${state === 'edit' ? 'being edited' : 'run `fetch`'}`)
    if (state === 'stale') stale++
    if (state === 'edit' || edited.length) edits++
  }
  if (edits) process.exit(1)
  if (!stale) console.log('Every file is packed and present.')
} else if (command === 'edit' || command === 'save') {
  const group = snapshotGroup(rest[0])
  const clone = assetsClone()
  try {
    if (command === 'edit') {
      await editSnapshot(root, lock, group, { clone, ...fetchOptions(remote()) })
      console.log(`${group}: writable copies are in place.`)
    } else {
      const result = saveSnapshot(root, lock, group, { clone, replace: flag('--replace') })
      console.log(
        `${result.written} file(s) written and ${result.deleted} deleted in ${clone}: review and commit them there.`,
      )
    }
  } catch (error) {
    fail(error.message)
  }
} else if (command === 'hint') {
  // runs on every install (package.json postinstall): never fails it, never hashes
  try {
    const pins = readLock(root)
    const stale = SNAPSHOT_GROUPS.filter((group) => snapshotState(root, pins, group) === 'stale')
    if (stale.length)
      console.log(
        `The ${stale.join(' and ')} data is not fetched: run \`bun run assets:fetch\` before building or testing.`,
      )
    const { missing } = status(root, pins, { hash: false })
    if (missing.length)
      console.log(
        `${missing.length} template picture(s), font and model file(s) are not fetched: run \`bun run assets:fetch\` before building.`,
      )
  } catch {}
} else if (command === 'pack') {
  const tag = option('--tag', `assets-${today}`)
  const groups = option('--group', '')
  let made
  try {
    if (flag('--snapshot')) {
      const group = snapshotGroup(option('--snapshot', ''))
      const options = { tag, outDir, cacheDir: userCacheDir(), clone: assetsClone() }
      made = [await packSnapshot(root, lock, group, options)]
      writeLock(root, lock)
      // from the pack just written, which also proves that it unpacks
      await fetchSnapshot(root, lock, group, { ...fetchOptions(outDir), replace: true })
    } else made = pack(root, lock, { outDir, tag, groups: groups ? groups.split(',') : undefined })
  } catch (error) {
    fail(error.message)
  }
  if (!made.length) console.log('Nothing to pack.')
  else {
    writeLock(root, lock)
    console.log(`Packed into ${join(outDir, tag)}:\n  ${made.join('\n  ')}`)
    console.log('Upload them (`upload`), then commit packs.json.')
  }
} else if (command === 'prune') {
  const paths = rest.filter((arg) => !arg.startsWith('--'))
  if (!paths.length) fail('Name the files to unpin, e.g. `prune packages/fonts/hosted/x/a.woff2`.')
  let result
  try {
    result = prune(root, lock, paths)
  } catch (error) {
    fail(error.message)
  }
  writeLock(root, lock)
  console.log(`Unpinned ${result.files.length} file(s).`)
  if (result.unusedPacks.length)
    console.log(`Packs no file uses any more: ${result.unusedPacks.join(', ')}`)
} else if (command === 'upload') {
  const snapshots = Object.values(lock.snapshots ?? {})
  const packs = { ...lock.packs, ...Object.fromEntries(snapshots.map((pin) => [pin.pack, pin])) }
  const tags = [...new Set(Object.values(packs).map((p) => p.tag))].sort()
  for (const tag of tags) {
    const names = Object.keys(packs).filter((name) => packs[name].tag === tag)
    const commit = snapshots.find((pin) => pin.tag === tag && pin.commit)?.commit
    const uploaded = new Set(
      (
        spawnSync(
          'gh',
          ['release', 'view', tag, '--repo', lock.repo, '--json', 'assets', '-q', '.assets[].name'],
          { encoding: 'utf8' },
        ).stdout ?? ''
      )
        .split('\n')
        .filter(Boolean),
    )
    const exists = uploaded.size > 0
    const todo = names.filter((name) => !uploaded.has(name))
    if (!todo.length) continue
    const files = todo.map((name) => {
      const path = join(outDir, tag, name)
      if (existsSync(path)) return path
      // zstd's bytes depend on Node's version, so a snapshot pack cannot be made again
      if (!lock.packs[name]) fail(`${path} is missing: pack ${name} again under a new tag`)
      console.log(`Rebuilding ${name} from its files...`)
      try {
        return rebuildPack(root, lock, name, outDir)
      } catch (error) {
        fail(error.message)
      }
    })
    const args = exists
      ? ['release', 'upload', tag, '--repo', lock.repo, ...files]
      : [
          'release',
          'create',
          tag,
          '--repo',
          lock.repo,
          '--latest=false',
          ...(commit ? ['--target', commit] : []),
          '--title',
          `Build files ${tag}`,
          '--notes',
          'Template pictures and hosted fonts for the build, pinned by packs.json. Not an app release.',
          ...files,
        ]
    console.log(['gh', ...args].join(' '))
    if (flag('--run') && spawnSync('gh', args, { stdio: 'inherit' }).status !== 0)
      fail(`Uploading ${tag} failed.`)
  }
} else {
  fail(
    'Usage: packs.mjs fetch [--replace] [--from <url|dir>] [--group <g,...>] [--only <g>] [--copy] [--no-cache] | edit <g> | save <g> | status | hint | pack [--group <g,...> | --snapshot <g>] | prune <path>... | upload [--run]',
  )
}
