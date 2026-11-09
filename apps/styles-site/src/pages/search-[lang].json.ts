// SPDX-License-Identifier: Apache-2.0
// The search index of one language (docs/spec/styles-site.md, Search).
import type { APIRoute } from 'astro'
import { SITE_LANGS, STYLES, STYLE_TAGS, browseDefs, type SiteLang } from '../lib/data'
import { searchEntries } from '../lib/style-words'

export const getStaticPaths = () => SITE_LANGS.map((lang) => ({ params: { lang } }))

export const GET: APIRoute = ({ params }) => {
  const lang = params.lang as SiteLang
  return new Response(
    JSON.stringify(searchEntries(STYLES, lang, STYLE_TAGS, browseDefs(lang).axes)),
  )
}
