// SPDX-License-Identifier: Apache-2.0
/**
 * The static-assets Workers that serve gladoffice.com (docs/spec/architecture.md, Build and
 * hosting): the app, the style site, the Help site and the developer docs, each a Worker of its
 * own on path routes of the one domain, configured by a wrangler file at the repository root.
 * The deploy guard (tools/check-deploy.mjs), the build check and the app's local servers read
 * the routes here, so a path goes to the same folder everywhere. Only `node:` imports: plain
 * Node runs it.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/** a section of the site that its own Worker serves */
type SiteSection = 'styles' | 'help' | 'docs'

interface SiteWorker {
  /** what the scripts and messages call it */
  site: 'app' | SiteSection
  /** its wrangler file at the repository root */
  config: string
  /** the folder its assets are, relative to the repository root (`dist`, …) */
  directory: string
  /** its route patterns (`gladoffice.com/styles/*`) */
  routes: string[]
}

/** The four Workers, the app's (the catch-all) first. */
const SITE_WORKER_FILES = [
  ['app', 'wrangler.toml'],
  ['styles', 'wrangler.styles.toml'],
  ['help', 'wrangler.help.toml'],
  ['docs', 'wrangler.docs.toml'],
] as const

/**
 * The routes a section's wrangler file holds (owner, 2026-12-01: the language first, English
 * without one): its root sitemaps, then `/<section>` and `/<section>/*` in English and under
 * each other language's code, in `langs`' order (`en` first).
 */
export function sectionRoutes(section: SiteSection, langs: readonly string[]): string[] {
  const host = 'gladoffice.com'
  return [
    `${host}/sitemap-${section}-*`,
    ...langs.flatMap((lang) => {
      const root = `${host}${lang === 'en' ? '' : `/${lang}`}/${section}`
      return [root, `${root}/*`]
    }),
  ]
}

/** The assets directory and the route patterns of a wrangler file's `text`. */
function parseWorkerConfig(text: string): { directory: string; routes: string[] } {
  const settings = text.split(/\r?\n/).map((line) => line.replace(/#.*$/, ''))
  const directory = settings
    .map((line) => /^\s*directory\s*=\s*"\.?\/?([^"]+)"/.exec(line)?.[1])
    .find(Boolean)
  if (!directory) throw new Error('a wrangler file without an [assets] directory')
  const routes = settings.flatMap((line) =>
    [...line.matchAll(/\bpattern\s*=\s*"([^"]+)"/g)].map((match) => match[1]!),
  )
  return { directory: directory.replace(/\/$/, ''), routes }
}

/** The Workers as the wrangler files at `repoRoot` configure them. */
export function readSiteWorkers(repoRoot: string): SiteWorker[] {
  return SITE_WORKER_FILES.map(([site, config]) => ({
    site,
    config,
    ...parseWorkerConfig(readFileSync(resolve(repoRoot, config), 'utf8')),
  }))
}

/** The path part of a route pattern: `gladoffice.com/styles/*` → `/styles/*`. */
const patternPath = (pattern: string) => pattern.slice(pattern.indexOf('/'))

/** Whether a route pattern matches `pathname`: `*` only at the end, any suffix. */
function routeMatches(pattern: string, pathname: string): boolean {
  const path = patternPath(pattern)
  return path.endsWith('*') ? pathname.startsWith(path.slice(0, -1)) : pathname === path
}

/**
 * How specific a matching pattern is, as Cloudflare picks the most specific route: a pattern
 * without `*` over any with one, then the longer literal path.
 */
const specificity = (pattern: string) => {
  const path = patternPath(pattern)
  return path.endsWith('*') ? path.length - 1 : Number.MAX_SAFE_INTEGER
}

/** The Worker that answers `pathname` (`/styles/zh/`), or undefined when no route matches. */
export function workerFor<T extends Pick<SiteWorker, 'routes'>>(
  pathname: string,
  workers: readonly T[],
): T | undefined {
  let best: T | undefined
  let bestScore = -1
  for (const worker of workers)
    for (const pattern of worker.routes)
      if (routeMatches(pattern, pathname) && specificity(pattern) > bestScore) {
        best = worker
        bestScore = specificity(pattern)
      }
  return best
}

/**
 * The address a file of an assets folder is served at (`path` relative to it): `a/b.html` at
 * `/a/b`, `a/index.html` at `/a/`, any other file at its own path (static assets' default
 * `html_handling`, `auto-trailing-slash`). `_headers` and `_redirects` are no assets.
 */
export function servedPath(path: string): string | undefined {
  if (path === '_headers' || path === '_redirects') return undefined
  if (path === 'index.html') return '/'
  if (path.endsWith('/index.html')) return `/${path.slice(0, -'index.html'.length)}`
  if (path.endsWith('.html')) return `/${path.slice(0, -'.html'.length)}`
  return `/${path}`
}

/**
 * Files of `worker`'s folder (`paths`, relative to it) whose address another Worker's route
 * would answer, or none: a file no visitor could reach, or a path taken from another site.
 * A `404.html` is the folder's not-found page (`not_found_handling`), never an address, and
 * the root `gladoffice-build.json` is the build record the deploy guard reads
 * (tools/build-source.mjs): unreachable on a section's Worker, and meant to be.
 */
export function misroutedFiles<T extends Pick<SiteWorker, 'routes'>>(
  worker: T,
  paths: readonly string[],
  workers: readonly T[],
): string[] {
  return paths.filter((path) => {
    if (path === '404.html' || path.endsWith('/404.html')) return false
    if (path === 'gladoffice-build.json') return false
    const served = servedPath(path)
    return served !== undefined && workerFor(served, workers) !== worker
  })
}
