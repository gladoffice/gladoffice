// SPDX-License-Identifier: Apache-2.0
import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

/**
 * `../tmp` next to the main checkout (AGENTS.md: job files go there), also from a worktree,
 * whose own `../tmp` is another folder; DOCS_FIDELITY_TMP overrides it.
 */
function tmpRoot() {
  if (process.env.DOCS_FIDELITY_TMP) return resolve(process.env.DOCS_FIDELITY_TMP)
  const common = spawnSync(
    'git',
    ['-C', ROOT, 'rev-parse', '--path-format=absolute', '--git-common-dir'],
    {
      encoding: 'utf8',
    },
  )
  return join(common.status === 0 ? dirname(common.stdout.trim()) : ROOT, '../tmp')
}

export const TMP = tmpRoot()

/** A run folder: a bare name is a folder of its own under `<tmp>/docs-fidelity`, anything with a slash is a path. */
export const runFolder = (value) =>
  /[\\/]/.test(value) ? resolve(value) : join(TMP, 'docs-fidelity', value)
