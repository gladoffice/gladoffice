#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Template pictures and hosted fonts outside git (docs/spec/architecture.md, Large
 * files outside git). Run from anywhere; paths are relative to the repository root.
 *
 *   node tools/packs/packs.mjs fetch [--replace] [--from <url|dir>] [--group <g,...>] [--only <g>] [--copy] [--no-cache]
 *       Fetches the files packs.json pins that are not on disk: the template
 *       pictures, the hosted fonts and the model library's files (only the named
 *       groups with --group: img, fonts, models, svg-library, tts, inpaint, colorize, denoise, motion, geo; --only names one). A pack of an optional group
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
 *   node tools/packs/packs.mjs status
 *       Lists files not in packs.json, changed since packed, or not fetched.
 *   node tools/packs/packs.mjs hint
 *       After `bun install`: says when pictures or fonts are not fetched. Never fails.
 *   node tools/packs/packs.mjs pack [--tag assets-YYYYMMDD]
 *       Packs new and changed files into new packs under <out>/<tag>/ and pins
 *       them in packs.json. <out> is GLADOFFICE_PACKS_OUT or .cache/packs-out.
 *       Upload the packs before pushing the commit.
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

if (command === 'fetch') {
  const source = option('--from', process.env.GLADOFFICE_ASSET_PACKS || defaultSource(lock))
  const noCache = flag('--no-cache')
  const groups = option('--group', '')
    ? option('--group', '').split(',')
    : groupsOption(option('--only', ''))
  for (const group of groups)
    if (!GROUP_NAMES.includes(group)) fail(`Unknown group ${group}: ${GROUP_NAMES.join(', ')}`)
  try {
    const { packs, files, unpublished } = await fetchPacks(root, lock, {
      source,
      groups,
      cacheDir: noCache ? join(root, '.cache', 'packs') : userCacheDir(),
      keep: !noCache,
      share: !noCache && !flag('--copy'),
      token: process.env.GITHUB_TOKEN || process.env.GH_TOKEN,
      replace: flag('--replace'),
      log: (line) => console.log(line),
    })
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
  if (unpacked.length || changed.length) process.exit(1)
  if (!missing.length) console.log('Every file is packed and present.')
} else if (command === 'hint') {
  // runs on every install (package.json postinstall): never fails it, never hashes
  try {
    const { missing } = status(root, readLock(root), { hash: false })
    if (missing.length)
      console.log(
        `${missing.length} template picture(s), font and model file(s) are not fetched: run \`bun run assets:fetch\` before building.`,
      )
  } catch {}
} else if (command === 'pack') {
  const tag = option('--tag', `assets-${today}`)
  const made = pack(root, lock, { outDir, tag })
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
  const tags = [...new Set(Object.values(lock.packs).map((p) => p.tag))].sort()
  for (const tag of tags) {
    const names = Object.keys(lock.packs).filter((name) => lock.packs[name].tag === tag)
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
    'Usage: packs.mjs fetch [--replace] [--from <url|dir>] [--group <g,...>] [--only <g>] [--copy] [--no-cache] | status | hint | pack | prune <path>... | upload [--run]',
  )
}
