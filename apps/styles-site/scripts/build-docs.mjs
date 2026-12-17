#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Builds the developer docs (docs/spec/docs-site.md, Build and hosting):
 *   1. what the pages read (scripts/docs-data.ts, under Bun: the format descriptions, the
 *      versions, the API contract, and what the command line prints: its help, its MCP tools
 *      and its op catalogues; the sample files; the top bar of every published language),
 *   2. `astro build --config astro.docs.config.mjs` into dist-docs/ (the pages at the paths
 *      they are served at: `docs.html`, `docs/cli.html`, a delivered language's
 *      `<lang>/docs/…`; the sitemaps at the root),
 *   3. the page script and the samples under docs/, and `_headers` (the security headers and
 *      the content security policy with the inline scripts by hash), the build record (the
 *      commit and whether the tree was clean when the build started; tools/build-source.mjs);
 *      prints the file count.
 * dist-docs/ deploys as a static-assets Worker of its own on gladoffice.com/docs and
 * /<lang>/docs (wrangler.docs.toml).
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join, relative } from 'node:path'
import { buildSource, writeSourceRecord } from '../../../tools/build-source.mjs'
import { DOCS_ASSETS, docsScriptPath } from '../src/docs/lib/assets.mjs'
import { REPO, SITE_ROOT } from '../src/lib/paths.mjs'
import { siteHeaderRule } from './site-headers.mjs'

const source = buildSource(REPO)
const OUT = join(REPO, 'dist-docs')
/** the build's file budget: a few hundred pages a language at most (docs-site.md, File count) */
export const FILE_BUDGET = 9000

const run = (command, argv, options = {}) => {
  const result = spawnSync(command, argv, { stdio: 'inherit', ...options })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run('bun', [join(SITE_ROOT, 'scripts', 'docs-data.ts')], { cwd: SITE_ROOT })
rmSync(OUT, { recursive: true, force: true })
run('npx', ['astro', 'build', '--silent', '--config', 'astro.docs.config.mjs'], {
  cwd: SITE_ROOT,
  env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
})

// the main site's page script, one cached file every page loads (lib/assets.mjs)
const { script } = JSON.parse(readFileSync(join(SITE_ROOT, '.cache', 'docs.json'), 'utf8')).chrome
writeFileSync(join(OUT, docsScriptPath(script).slice(1)), script)
// the sample files (docs-data.ts wrote them), downloaded from /docs/samples/
const SAMPLES = join(SITE_ROOT, '.cache', 'docs-samples')
mkdirSync(join(OUT, 'docs', 'samples'), { recursive: true })
for (const name of readdirSync(SAMPLES))
  copyFileSync(join(SAMPLES, name), join(OUT, 'docs', 'samples', name))

const files = []
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path)
    else files.push(path)
  }
}
walk(OUT)

// _headers: the CSP allows our own origin and the inline scripts by hash (as build-help.mjs)
const hashes = new Set()
for (const file of files.filter((f) => f.endsWith('.html')))
  for (const match of readFileSync(file, 'utf8').matchAll(
    /<script(?![^>]*\b(?:src=|type="application\/(?:ld\+)?json"))[^>]*>([\s\S]*?)<\/script>/g,
  ))
    if (match[1]) hashes.add(`'sha256-${createHash('sha256').update(match[1]).digest('base64')}'`)
const csp = [
  "default-src 'self'",
  `script-src 'self' ${[...hashes].sort().join(' ')}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')
writeFileSync(
  join(OUT, '_headers'),
  [
    '# The developer docs (docs/spec/docs-site.md, Build and hosting): apps/styles-site/scripts/build-docs.mjs',
    ...siteHeaderRule(csp),
    `${DOCS_ASSETS}*`,
    '  ! Cache-Control',
    '  Cache-Control: public, max-age=31536000, immutable',
    '/docs/samples/*',
    '  Content-Disposition: attachment',
    '',
  ].join('\n'),
)
writeSourceRecord(OUT, source)

// with _headers and the build record
const count = files.length + 2
console.log(
  `${relative(REPO, OUT)}: ${count} files (${files.filter((f) => f.endsWith('.html')).length} pages)`,
)
if (count > FILE_BUDGET) {
  console.error(`over the docs' file budget of ${FILE_BUDGET}`)
  process.exit(1)
}
