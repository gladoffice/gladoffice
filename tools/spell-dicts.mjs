#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * The desktop app's spelling dictionaries (docs/spec/desktop-electron.md, Spelling in the
 * documents editor): Chromium's Hunspell dictionaries, served from the font site's `dict/`.
 *
 *   node tools/spell-dicts.mjs [--out packages/fonts/dict]
 *
 * Writes each language's newest `.bdic` under the lower-case name Electron asks for, and
 * `source/` with the repository's `.dic`, `.aff` and `.dic_delta` files, READMEs and licences
 * (the dictionaries are GPL, LGPL, MPL, Apache or BSD-like: their sources go beside them).
 * Then `node tools/packs/packs.mjs pack` packs the folder (group `dict`).
 */
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// The chromium/deps/hunspell_dictionaries commit with the .bdic versions Electron 45's
// Chromium asks for (de-DE-3-0, gl-1-0, en-US-10-2…): the next commit bumped eight of them.
// Change it with the Electron version.
const DICTIONARIES_COMMIT = 'cee14e319bb7603a1157bb4d1e216be64ee82b77'
const REPO = 'https://chromium.googlesource.com/chromium/deps/hunspell_dictionaries'
const SKIPPED = /^(\.git|\.gitignore|codereview\.settings|.*\.py)$/
const BDIC = /^(.+)-(\d+)-(\d+)\.bdic$/

/** The newest `.bdic` of each language, without the test language `xx-XX`. */
export function newestDictionaries(names) {
  const newest = new Map()
  for (const name of names) {
    const m = BDIC.exec(name)
    if (!m || m[1] === 'xx-XX') continue
    const version = Number(m[2]) * 1000 + Number(m[3])
    if (!newest.has(m[1]) || newest.get(m[1]).version < version) newest.set(m[1], { name, version })
  }
  return [...newest.values()].map((entry) => entry.name).sort()
}

function files(dir, base = dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => !SKIPPED.test(entry.name))
    .flatMap((entry) =>
      entry.isDirectory()
        ? files(join(dir, entry.name), base)
        : [relative(base, join(dir, entry.name))],
    )
}

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const at = process.argv.indexOf('--out')
  const out = resolve(root, at > 0 ? process.argv[at + 1] : 'packages/fonts/dict')
  const work = mkdtempSync(join(tmpdir(), 'spell-dicts-'))
  try {
    const git = (...args) => execFileSync('git', args, { cwd: work, stdio: 'inherit' })
    git('init', '-q')
    git('fetch', '-q', '--depth', '1', REPO, DICTIONARIES_COMMIT)
    git('-c', 'advice.detachedHead=false', 'checkout', '-q', 'FETCH_HEAD')
    rmSync(out, { recursive: true, force: true })
    const all = files(work)
    const served = new Set(newestDictionaries(all))
    for (const path of all) {
      if (path.endsWith('.bdic') && !served.has(path)) continue
      // Electron asks for the file name in lower case (`en-us-10-2.bdic`)
      const target = served.has(path) ? join(out, path.toLowerCase()) : join(out, 'source', path)
      mkdirSync(dirname(target), { recursive: true })
      copyFileSync(join(work, path), target)
    }
    console.log(`${served.size} dictionaries in ${out}`)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
