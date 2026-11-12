#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * The guard before every deploy of the main site (`bun run deploy`; docs/deploy-cloudflare.md,
 * step 8): refuses a `dist/` without its build record, one marked sparse
 * (docs/spec/architecture.md, Sparse worktrees) and one that fails `check-web-build`.
 *   node tools/check-deploy.mjs [dist]
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** runs the build check on `dist` as `node tools/check-web-build.mjs` does; true when it passes */
function checkWebBuild(dist) {
  const result = spawnSync(process.execPath, [join(ROOT, 'tools/check-web-build.mjs'), dist], {
    cwd: ROOT,
    stdio: 'inherit',
  })
  return result.status === 0
}

/** Why `dist` must not be deployed, or null; `check(dist)` is the build check. */
export function deployRefusal(dist, check = checkWebBuild) {
  const record = join(dist, 'gladoffice-build.json')
  if (!existsSync(record)) return `${record} is missing: build with bun run build:site first`
  if (JSON.parse(readFileSync(record, 'utf8')).sparse === true)
    return 'dist/ is a sparse build (GLADOFFICE_SPARSE_BUILD=1, without the template pictures): build again in a full checkout'
  if (!check(dist)) return 'dist/ fails node tools/check-web-build.mjs (above)'
  return null
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = resolve(ROOT, process.argv[2] ?? 'dist')
  const refusal = deployRefusal(dist)
  if (refusal) {
    console.error(`Not deploying: ${refusal}.`)
    process.exitCode = 1
  } else console.log(`${dist} passed the deploy checks.`)
}
