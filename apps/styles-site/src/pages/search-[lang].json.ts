// SPDX-License-Identifier: Apache-2.0
// The search index of one language (docs/spec/styles-site.md, Search).
import type { APIRoute } from 'astro'
import { SITE_LANGS, STYLES, type SiteLang } from '../lib/data'
import { entryOf } from '../lib/search-core'

export const getStaticPaths = () => SITE_LANGS.map((lang) => ({ params: { lang } }))

export const GET: APIRoute = ({ params }) => {
  const lang = params.lang as SiteLang
  const entries = STYLES.map((s) =>
    entryOf(s.id, s.names[lang], s.terms[lang], lang === 'en' ? [] : [s.names.en, ...s.terms.en]),
  )
  return new Response(JSON.stringify(entries))
}
