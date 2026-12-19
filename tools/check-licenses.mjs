// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Dependency license gate: every production dependency must carry a license from
 * the permissive allowlist, so a copyleft dependency cannot slip into a release.
 * Walks the installed packages (run after `bun install`) from each workspace's
 * dependencies, optional and peer dependencies, never devDependencies; the Rust
 * engine's equivalent is cargo-deny (apps/sheets/native/xlsx-engine/deny.toml).
 * Build and test tools (Vite, Astro and what they pull in) are devDependencies, also in
 * apps that only build a static site, because none of their code ships
 * (docs/spec/architecture.md, Dependency rules).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

const ALLOWED = new Set([
  'MIT',
  'MIT-0',
  'Apache-2.0',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
  'BlueOak-1.0.0',
  'CC0-1.0',
  'Zlib',
  'Unlicense',
  'Python-2.0',
  'Unicode-3.0',
  'OFL-1.1',
])

/** Packages whose published package.json lacks a license field; license
 * verified manually against the LICENSE file shipped in the package. */
const EXCEPTIONS = {
  '@univerjs/telemetry': 'Apache-2.0',
  // mermaid dependency; ships an MIT `license` file but no package.json field
  khroma: 'MIT',
}

/** Licences outside the allowlist that were reviewed for one package and version (a new
 * version of the package fails until it is reviewed again). */
const REVIEWED = {
  // MPL-2.0 is file-level copyleft: only changes to its own files must be published, and we
  // make none. One unmodified copy serves the video export of Slides and Design, the Video
  // viewer and Music's M4A export; source offered in NOTICE.md (owner decision, 2026-11-12).
  'mediabunny@1.61.6': 'MPL-2.0',
}

/** Minimal SPDX expression check: OR passes if any branch is allowed,
 * AND requires every branch, WITH falls back to the base license. */
function isAllowed(expr) {
  let s = expr.trim()
  while (s.startsWith('(') && s.endsWith(')')) {
    const inner = s.slice(1, -1)
    let depth = 0
    let balanced = true
    for (const ch of inner) {
      if (ch === '(') depth++
      else if (ch === ')') depth--
      if (depth < 0) balanced = false
    }
    if (!balanced || depth !== 0) break
    s = inner.trim()
  }
  const splitTop = (sep) => {
    const parts = []
    let depth = 0
    let start = 0
    for (let i = 0; i <= s.length - sep.length; i++) {
      if (s[i] === '(') depth++
      else if (s[i] === ')') depth--
      else if (depth === 0 && s.startsWith(sep, i)) {
        parts.push(s.slice(start, i))
        start = i + sep.length
        i += sep.length - 1
      }
    }
    parts.push(s.slice(start))
    return parts
  }
  const orParts = splitTop(' OR ')
  if (orParts.length > 1) return orParts.some(isAllowed)
  const andParts = splitTop(' AND ')
  if (andParts.length > 1) return andParts.every(isAllowed)
  // legacy "A/B" dual-license shorthand
  const slashParts = s.includes('/') ? s.split('/') : [s]
  if (slashParts.length > 1) return slashParts.some(isAllowed)
  const withParts = s.split(' WITH ')
  return ALLOWED.has(withParts[0].trim())
}

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
const root = readJson(join(ROOT, 'package.json'))
const workspaces = [ROOT]
for (const pattern of root.workspaces) {
  const base = join(ROOT, pattern.replace(/\/\*$/, ''))
  for (const name of readdirSync(base))
    if (existsSync(join(base, name, 'package.json'))) workspaces.push(join(base, name))
}
const local = new Set(workspaces.map((dir) => readJson(join(dir, 'package.json')).name))

/** The directory Node resolves `name` to from `from`, or null when it is not installed. */
function resolve(name, from) {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name)
    if (existsSync(join(candidate, 'package.json'))) return candidate
    if (dir === ROOT || dirname(dir) === dir) return null
  }
}

const runtime = (pkg) =>
  Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies, ...pkg.peerDependencies })

const violations = []
const seen = new Set()
const queue = workspaces.map((dir) => [dir, readJson(join(dir, 'package.json'))])
while (queue.length) {
  const [dir, pkg] = /** @type {[string, unknown]} */ (queue.pop())
  for (const name of runtime(pkg)) {
    if (local.has(name)) continue
    const found = resolve(name, dir)
    // optional and platform-specific packages may not be installed here
    if (!found || seen.has(found)) continue
    seen.add(found)
    const dep = readJson(join(found, 'package.json'))
    queue.push([found, dep])
    const license =
      (typeof dep.license === 'string' ? dep.license : dep.license?.type) ??
      dep.licenses?.map((l) => l.type ?? l).join(' OR ') ??
      EXCEPTIONS[name]
    if (!license) {
      violations.push(`${name}: no license field (add to EXCEPTIONS after verifying)`)
    } else if (!isAllowed(license) && REVIEWED[`${dep.name}@${dep.version}`] !== license) {
      violations.push(`${name}: ${license}`)
    }
  }
}
if (process.env.LICENSES_LIST)
  console.log(
    [...seen]
      .map((dir) => {
        const pkg = readJson(join(dir, 'package.json'))
        return `${pkg.name}@${pkg.version}`
      })
      .sort()
      .join('\n'),
  )

if (violations.length > 0) {
  console.error('Disallowed or unknown licenses in production dependencies:\n')
  for (const v of violations) console.error(`  ${v}`)
  console.error('\nAllowlist lives in tools/check-licenses.mjs.')
  process.exit(1)
}

console.log(`All ${seen.size} production dependency licenses are within the allowlist.`)
