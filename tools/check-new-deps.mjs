// SPDX-License-Identifier: Apache-2.0
// New third-party dependencies need a deliberate entry (docs/testing/ci.md, Supply chain): every
// package that a tracked package.json names in dependencies, devDependencies,
// optionalDependencies or peerDependencies, other than our own workspaces, must be in
// tools/dependency-allowlist.json with a reason. An entry that nothing uses any more fails too,
// so the list only holds what is installed.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
// long enough that "ok" or "needed" does not pass for a reason
const MIN_REASON = 15
const FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']

/** @param {Record<string, any>[]} manifests @param {Record<string, string>} allowlist */
export function checkDeps(manifests, allowlist) {
  const own = new Set(manifests.map((manifest) => manifest.name).filter(Boolean))
  const used = new Map()
  for (const manifest of manifests)
    for (const field of FIELDS)
      for (const [key, spec] of Object.entries(manifest[field] ?? {})) {
        if (own.has(key) || String(spec).startsWith('workspace:')) continue
        // `npm:other@1` installs `other`; an address stands for itself
        const name = /^npm:(@?[^@]+)/.exec(spec)?.[1] ?? (/[:/]/.test(spec) ? spec : key)
        if (!used.has(name)) used.set(name, [])
        used.get(name).push(manifest.__path ?? manifest.name)
      }
  const errors = []
  for (const [name, where] of [...used].sort(([a], [b]) => a.localeCompare(b))) {
    const reason = allowlist[name]
    if (reason === undefined)
      errors.push(
        `${name} (${where.join(', ')}) is a new third-party dependency: add it to tools/dependency-allowlist.json with the reason we need it`,
      )
    else if (typeof reason !== 'string' || reason.trim().length < MIN_REASON)
      errors.push(`${name}: its allowlist entry needs a reason of ${MIN_REASON} characters or more`)
  }
  for (const name of Object.keys(allowlist).sort())
    if (!used.has(name)) errors.push(`${name} is in the allowlist but no package.json names it`)
  return errors
}

function main() {
  const files = spawnSync('git', ['ls-files', '-z', '--', 'package.json', '**/package.json'], {
    cwd: ROOT,
    encoding: 'utf8',
  })
    .stdout.split('\0')
    .filter(Boolean)
  const manifests = files.map((path) => ({
    ...JSON.parse(readFileSync(join(ROOT, path), 'utf8')),
    __path: path,
  }))
  const allowlist = JSON.parse(readFileSync(join(ROOT, 'tools/dependency-allowlist.json'), 'utf8'))
  const errors = checkDeps(manifests, allowlist)
  for (const error of errors) console.error(error)
  if (errors.length) process.exit(1)
  console.log(
    `check-new-deps: ${Object.keys(allowlist).length} third-party dependencies, all listed`,
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
