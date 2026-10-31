// SPDX-License-Identifier: Apache-2.0
// Home's browse index of one language (docs/spec/styles-site.md, Browsing the styles).
import type { APIRoute } from 'astro'
import { SITE_LANGS, browseRows, type SiteLang } from '../lib/data'

export const getStaticPaths = () => SITE_LANGS.map((lang) => ({ params: { lang } }))

export const GET: APIRoute = ({ params }) =>
  new Response(JSON.stringify(browseRows(params.lang as SiteLang)))
