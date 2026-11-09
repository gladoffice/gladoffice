// SPDX-License-Identifier: Apache-2.0
// The search index of one language (docs/spec/styles-site.md, Search).
import type { APIRoute } from 'astro'
import { SITE_LANGS, STYLES, STYLE_TAGS, browseDefs, type SiteLang } from '../lib/data'
import { entryOf } from '../lib/search-core'
import { searchWords } from '../lib/style-words'

export const getStaticPaths = () => SITE_LANGS.map((lang) => ({ params: { lang } }))

export const GET: APIRoute = ({ params }) => {
  const lang = params.lang as SiteLang
  const axes = browseDefs(lang).axes
  const entries = STYLES.map((s) =>
    entryOf(
      s.id,
      s.names[lang],
      searchWords(s, lang, STYLE_TAGS, axes),
      lang === 'en' ? [] : [s.names.en, ...s.aliases.en, ...s.keywords.en],
      s.aliases[lang][0],
    ),
  )
  return new Response(JSON.stringify(entries))
}
