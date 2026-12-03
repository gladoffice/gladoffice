// SPDX-License-Identifier: Apache-2.0
// One sitemap per language with translated pages, at the site's root (docs/spec/help-site.md,
// Search engines).
import type { APIRoute } from 'astro'
import { CONTENT, SITE_URL } from '../lib/site'
import { helpSitemap, sitemapLanguages } from '../lib/sitemap'
import type { HelpLang } from '../lib/content'

export const getStaticPaths = () => sitemapLanguages(CONTENT).map((lang) => ({ params: { lang } }))

export const GET: APIRoute = ({ params }) =>
  new Response(helpSitemap(params.lang as HelpLang, SITE_URL, CONTENT), {
    headers: { 'Content-Type': 'application/xml' },
  })
