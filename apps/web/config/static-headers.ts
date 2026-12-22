// SPDX-License-Identifier: Apache-2.0
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'

/**
 * Types by extension for the hosts that serve the build themselves: the local static server
 * and the desktop app's scheme (docs/spec/desktop-electron.md, Loading code under the app
 * scheme). Module scripts and workers are refused under any type but JavaScript (the pdf.js
 * worker, onnxruntime), and WebAssembly compiles while it streams only as application/wasm.
 */
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.xml': 'application/xml',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.glb': 'model/gltf-binary',
  '.gz': 'application/gzip',
}

export function contentType(file: string): string {
  return CONTENT_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream'
}

/**
 * The lines every Cloudflare Pages site's `/*` rule ends with: Pages adds Network Error Logging
 * headers even with the zone's NEL setting off, and a browser that gets them sends reports to
 * a.nel.cloudflare.com, a third-party request (docs/spec/architecture.md, Build and hosting;
 * decision 2026-12-21). The release's live check refuses a site that still sends
 * them (tools/release-manifest.mjs).
 */
export const NO_ERROR_REPORTS = '  ! NEL\n  ! Report-To\n'

/**
 * The `_headers` of a Pages site of public files (templates, pictures, the style site's
 * thumbnails): any page may read them (CORS), the main site's COEP accepts them (CORP), and
 * their names are not content hashes, so browsers revalidate them.
 */
export const PUBLIC_SITE_HEADERS = `# SPDX-License-Identifier: Apache-2.0
/*
  Access-Control-Allow-Origin: *
  Cross-Origin-Resource-Policy: cross-origin
  X-Content-Type-Options: nosniff
  Cache-Control: no-cache
${NO_ERROR_REPORTS}`

/**
 * The address Cloudflare Pages serves an HTML file at: it answers `/a.html` with 308 to `/a` and
 * `/a/index.html` with 308 to `/a/`, and what the browser ends up with has the `_headers` rules of
 * that address only (https://developers.cloudflare.com/pages/configuration/serving-pages/).
 */
export const pagesAddress = (path: string): string =>
  path.replace(/\/index\.html$/, '/').replace(/\.html$/, '')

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
    // a header two matching rules set is joined, as Cloudflare does: two CSPs both apply
    for (const [name, value] of Object.entries(rule.headers))
      headers[name] = headers[name] === undefined ? value : `${headers[name]}, ${value}`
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
