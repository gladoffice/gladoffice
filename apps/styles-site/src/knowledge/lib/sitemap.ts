// SPDX-License-Identifier: Apache-2.0
// The Knowledge site's sitemaps and alias redirects (docs/spec/knowledge-site.md, Search
// engines, URLs). Pure: the endpoints and the tests use it.
import { LANGS, indexLanguages, languagesOf, type Content, type KnowledgeLang } from './content'
import { ALIASES } from './format-icon'
import { INDEX_IDS, pathOf } from './links'
import { hreflangOf } from '../../lib/seo'

const xml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** every page id with the languages it is translated into, English first */
export function translatedPages(content: Content): [string, KnowledgeLang[]][] {
  const index = indexLanguages(content)
  return [
    ...INDEX_IDS.map((id): [string, KnowledgeLang[]] => [id, index]),
    ...content.pages.map((p): [string, KnowledgeLang[]] => [p.id, languagesOf(p)]),
  ]
}

/** the languages that get a sitemap: English and every language with a translated page */
export const sitemapLanguages = (content: Content): KnowledgeLang[] => {
  const used = new Set(translatedPages(content).flatMap(([, langs]) => langs))
  return LANGS.filter((l) => l === 'en' || used.has(l))
}

/**
 * `sitemap-knowledge-<lang>.xml`: the pages translated into `lang`, each with its alternates
 * (the translated languages and `x-default`, English). `site`: the origin with a trailing slash.
 */
export function knowledgeSitemap(lang: KnowledgeLang, site: string, content: Content): string {
  const url = (id: string, l: string) => new URL(pathOf(id, l), site).href
  const entries = translatedPages(content)
    .filter(([, langs]) => langs.includes(lang))
    .map(
      ([id, langs]) =>
        `<url><loc>${xml(url(id, lang))}</loc>${[
          ...langs.map(
            (l) => `<xhtml:link rel="alternate" hreflang="${hreflangOf(l)}" href="${xml(url(id, l))}"/>`,
          ),
          `<xhtml:link rel="alternate" hreflang="x-default" href="${xml(url(id, 'en'))}"/>`,
        ].join('')}</url>\n`,
    )
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${entries.join('')}</urlset>
`
}

/** `_redirects` lines: a format's other spellings to its page, in every language */
export function aliasRedirects(content: Content): string {
  const lines: string[] = []
  for (const [alias, ext] of Object.entries(ALIASES).sort())
    if (content.byId.has(`formats/${ext}`) && !content.byId.has(`formats/${alias}`))
      lines.push(`/formats/${alias} /formats/${ext} 301`, `/:lang/formats/${alias} /:lang/formats/${ext} 301`)
  return lines.length ? `# the Knowledge site's format spellings (docs/spec/knowledge-site.md, URLs)\n${lines.join('\n')}\n` : ''
}
