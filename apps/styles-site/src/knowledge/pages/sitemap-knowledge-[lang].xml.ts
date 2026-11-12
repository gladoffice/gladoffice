// SPDX-License-Identifier: Apache-2.0
// One sitemap per language with translated pages (docs/spec/knowledge-site.md, Search engines).
import type { APIRoute } from 'astro'
import { CONTENT, SITE_URL } from '../lib/site'
import { knowledgeSitemap, sitemapLanguages } from '../lib/sitemap'
import type { KnowledgeLang } from '../lib/content'

export const getStaticPaths = () => sitemapLanguages(CONTENT).map((lang) => ({ params: { lang } }))

export const GET: APIRoute = ({ params }) =>
  new Response(knowledgeSitemap(params.lang as KnowledgeLang, SITE_URL, CONTENT), {
    headers: { 'Content-Type': 'application/xml' },
  })
