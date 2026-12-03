// SPDX-License-Identifier: Apache-2.0
/**
 * The site-wide header rule of the style site, the Help site and the developer docs
 * (docs/spec/styles-site.md, Header rules; help-site.md and docs-site.md, Build and hosting). Each deploys as a static-assets Worker of
 * its own, so its `_headers` carries the whole set: the app's site-wide headers
 * (`apps/web/public/_headers`, rule `/*`) without the app's policy, its Trusted Types report and
 * its `require-corp`, then the site's own Content-Security-Policy.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO } from '../src/lib/paths.mjs'

/** the app's headers a site of pages does not take */
const APP_ONLY =
  /^(?:Content-Security-Policy|Content-Security-Policy-Report-Only|Cross-Origin-Embedder-Policy):/

/** The `/*` rule's lines for a site whose policy is `csp`, from the app's `_headers` text. */
export function siteHeaderRule(
  csp,
  appHeaders = readFileSync(join(REPO, 'apps', 'web', 'public', '_headers'), 'utf8'),
) {
  const lines = appHeaders.split(/\r?\n/)
  const start = lines.findIndex((line) => line.trim() === '/*')
  if (start < 0) throw new Error('apps/web/public/_headers has no /* rule')
  const end = lines.findIndex((line, i) => i > start && !/^\s/.test(line))
  const headers = lines
    .slice(start + 1, end < 0 ? undefined : end)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('!') && !APP_ONLY.test(line))
  return ['/*', ...headers.map((line) => `  ${line}`), `  Content-Security-Policy: ${csp}`]
}
