// SPDX-License-Identifier: Apache-2.0
// Two branches of a .gladsheet folder merged by plain git in a temporary repository (no driver,
// no attributes, no configuration file): the merge the format is made for.
import { spawnSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import type { GladsheetFiles } from '../src/index'

export const HAS_GIT = spawnSync('git', ['--version']).status === 0

const ID = [
  '-c',
  'user.name=test',
  '-c',
  'user.email=test@example.invalid',
  '-c',
  'commit.gpgsign=false',
]

function git(cwd: string, ...args: string[]): { ok: boolean; out: string } {
  const r = spawnSync('git', [...ID, ...args], { cwd, encoding: 'utf8' })
  return { ok: r.status === 0, out: (r.stdout ?? '') + (r.stderr ?? '') }
}

function writeTree(dir: string, files: GladsheetFiles): void {
  for (const name of readdirSync(dir))
    if (name !== '.git') rmSync(join(dir, name), { recursive: true, force: true })
  for (const [n, d] of files) {
    const p = join(dir, ...n.split('/'))
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, d)
  }
}

function readTree(dir: string, root = dir, out: GladsheetFiles = new Map()): GladsheetFiles {
  for (const name of readdirSync(dir)) {
    if (name === '.git') continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) readTree(p, root, out)
    else out.set(relative(root, p).split(sep).join('/'), new Uint8Array(readFileSync(p)))
  }
  return out
}

/** Commit `base`, branch `a` and `b` from it, merge b into a. */
export function gitMerge(
  base: GladsheetFiles,
  a: GladsheetFiles,
  b: GladsheetFiles,
): { clean: boolean; files: GladsheetFiles } {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), 'gladsheet-merge-'))
  try {
    git(dir, 'init', '-q', '-b', 'main')
    const commit = (files: GladsheetFiles, msg: string) => {
      writeTree(dir, files)
      git(dir, 'add', '-A')
      git(dir, 'commit', '-q', '--allow-empty', '-m', msg)
    }
    commit(base, 'base')
    git(dir, 'checkout', '-q', '-b', 'b')
    commit(b, 'b')
    git(dir, 'checkout', '-q', 'main')
    commit(a, 'a')
    const clean = git(dir, 'merge', '-q', '--no-edit', 'b').ok
    return { clean, files: readTree(dir) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
