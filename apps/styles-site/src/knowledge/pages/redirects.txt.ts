// SPDX-License-Identifier: Apache-2.0
// The alias spellings' redirect lines (docs/spec/knowledge-site.md, URLs); the build moves this
// file to `_redirects` (scripts/build-knowledge.mjs), as Astro skips page names with `_`.
import type { APIRoute } from 'astro'
import { CONTENT } from '../lib/site'
import { aliasRedirects } from '../lib/sitemap'

export const GET: APIRoute = () =>
  new Response(aliasRedirects(CONTENT), { headers: { 'Content-Type': 'text/plain' } })
