// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * The version the shell shows (docs/spec/shell.md, About): the release, and the commit
 * when the build runs in a git checkout. The style site's About dialog shows the same.
 */
export function buildVersion(repoRoot: string): string {
  const { version } = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8')) as {
    version: string
  }
  try {
    const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: repoRoot,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim()
    return commit ? `${version} (${commit})` : version
  } catch {
    return version
  }
}
