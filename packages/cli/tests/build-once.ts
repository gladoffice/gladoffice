// SPDX-License-Identifier: Apache-2.0
// bin/gladoffice builds dist/ in a checkout when it is missing or stale. Test files run in
// parallel, and on GitHub's runner (no ../tmp/build.lock) two of them built at once: one
// emptied stylepick's dist/static while the other wrote into it (ci.yml, 2026-12-20). The
// build runs here once, before any test file starts.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export default function setup(): void {
  const bin = fileURLToPath(new URL('../bin/gladoffice', import.meta.url))
  const r = spawnSync(process.execPath, [bin, '--version'], {
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  if (r.status !== 0) throw new Error(`${bin} --version failed (${r.status ?? r.error?.message})`)
}
