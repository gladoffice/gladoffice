// SPDX-License-Identifier: Apache-2.0
// One sitemap per published language at the site's root (docs/spec/docs-site.md, Search
// engines): every page in that language, a plain `<loc>` each; the alternates are in the
// pages' heads.
import type { APIRoute } from 'astro'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { docsPathOf } from '../lib/links'
import { LANGS, PAGES, absolute } from '../lib/site'

export const getStaticPaths = () => LANGS.map((lang) => ({ params: { lang } }))

export const GET: APIRoute = ({ params }) =>
  new Response(
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${PAGES.map((p) => `<url><loc>${escapeMarkup(absolute(docsPathOf(p.id, params.lang!)))}</loc></url>\n`).join('')}</urlset>
`,
    { headers: { 'Content-Type': 'application/xml' } },
  )
