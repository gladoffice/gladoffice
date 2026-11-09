// SPDX-License-Identifier: Apache-2.0
// The search's synonyms in one language (docs/spec/styles-site.md, Search): the template
// search's lexicon, cut to the concepts that can matter for the styles.
import type { APIRoute } from 'astro'
import { SITE_LANGS, STYLES, STYLE_TAGS, browseDefs, type SiteLang } from '../lib/data'
import { searchEntries } from '../lib/style-words'
import { readLexicon, styleSynonyms } from '../lib/synonyms'

export const getStaticPaths = () => SITE_LANGS.map((lang) => ({ params: { lang } }))

export const GET: APIRoute = ({ params }) => {
  const lang = params.lang as SiteLang
  const entries = searchEntries(STYLES, lang, STYLE_TAGS, browseDefs(lang).axes)
  const tables = [readLexicon(lang), ...(lang === 'en' ? [] : [readLexicon('en')])]
  return new Response(JSON.stringify(styleSynonyms(entries, tables)))
}
