// SPDX-License-Identifier: Apache-2.0
import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve, sep } from 'node:path'

interface HeaderRule {
  path: RegExp
  headers: Record<string, string>
  /** `! Name`: headers this rule takes away from the rules matched before it */
  detach: string[]
}

/** Parse the simple generic-host format shipped in dist/_headers. */
export function parseStaticHeaders(source: string): HeaderRule[] {
  const rules: HeaderRule[] = []
  let current: HeaderRule | undefined
  for (const line of source.split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    if (line.startsWith('/')) {
      const expression = line
        .trim()
        .split('*')
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('.*')
      current = { path: new RegExp(`^${expression}$`), headers: {}, detach: [] }
      rules.push(current)
    } else if (current && /^\s+!/.test(line)) {
      current.detach.push(line.replace(/^\s+!\s*/, '').trim())
    } else if (current && /^\s/.test(line)) {
      const colon = line.indexOf(':')
      if (colon > 0) current.headers[line.slice(0, colon).trim()] = line.slice(colon + 1).trim()
    }
  }
  return rules
}

/**
 * The rules of the `_headers` file at `path`, read again whenever the file changes: a
 * preview server left running across a rebuild serves the new build's headers, not the
 * ones it started with (a stale Present-frame CSP hash blocks its bootstrap script). While
 * the file is missing (not built yet, or removed mid-rebuild) there are no rules, and the
 * server keeps running.
 */
export function staticHeadersFile(path: string): () => HeaderRule[] {
  let stamp = -1
  let rules: HeaderRule[] = []
  return () => {
    try {
      const changed = statSync(path).mtimeMs
      if (changed !== stamp) {
        rules = parseStaticHeaders(readFileSync(path, 'utf8'))
        stamp = changed
      }
    } catch {
      stamp = -1
      rules = []
    }
    return rules
  }
}

/** The headers of `pathname`: every matching rule in order, each detaching (`! Name`) first. */
export function headersForPath(rules: HeaderRule[], pathname: string): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const rule of rules.filter((r) => r.path.test(pathname))) {
    for (const name of rule.detach) delete headers[name]
    Object.assign(headers, rule.headers)
  }
  return headers
}

/**
 * Whether `pathname` names a file (an extension other than .html) that `root` lacks: the
 * production preview answers it with 404, not the single-page fallback, so a window on an
 * older release gets a clear failure for a chunk the build removed
 * (docs/spec/architecture.md, A release removes the previous release's lazy chunks).
 */
export function missingFile(root: string, pathname: string): boolean {
  let path: string
  try {
    path = decodeURIComponent(pathname)
  } catch {
    return false
  }
  if (!/\.[a-z0-9]+$/i.test(path) || path.endsWith('.html')) return false
  const file = resolve(root, `.${path}`)
  if (!file.startsWith(root + sep)) return false
  return !existsSync(file)
}
