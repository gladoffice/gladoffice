// SPDX-License-Identifier: Apache-2.0
// The Help site's sitemaps and alias redirects (docs/spec/help-site.md, Search
// engines, URLs). Pure: the endpoints and the tests use it.
import { escapeMarkup } from '@gladoffice/platform/escape'
import { LANGS, indexLanguages, languagesOf, type Content, type HelpLang } from './content'
import { ALIASES } from './format-icon'
import { INDEX_IDS, pathOf } from './links'
import { SHORTCUT_PAGE_IDS } from './shortcuts'

/** every page id with the languages it is translated into, English first */
function translatedPages(content: Content): [string, HelpLang[]][] {
  const index = indexLanguages(content)
  return [
    ...INDEX_IDS.map((id): [string, HelpLang[]] => [id, index]),
    ...content.pages.map((p): [string, HelpLang[]] => [p.id, languagesOf(p)]),
    // each app's keyboard page: its rows are the editor's own, in every language (Guide pages)
    ...[...SHORTCUT_PAGE_IDS].map((id): [string, HelpLang[]] => [id, [...LANGS]]),
  ]
}

/** the languages that get a sitemap: English and every language with a translated page */
export const sitemapLanguages = (content: Content): HelpLang[] => {
  const used = new Set(translatedPages(content).flatMap(([, langs]) => langs))
  return LANGS.filter((l) => l === 'en' || used.has(l))
}

/**
 * `sitemap-help-<lang>.xml`: the pages translated into `lang`, each a plain `<loc>`; the
 * alternates are in each page's head (Search engines). `site`: the origin with a trailing slash.
 */
export function helpSitemap(lang: HelpLang, site: string, content: Content): string {
  const url = (id: string, l: string) => new URL(pathOf(id, l), site).href
  const entries = translatedPages(content)
    .filter(([, langs]) => langs.includes(lang))
    .map(([id]) => `<url><loc>${escapeMarkup(url(id, lang))}</loc></url>\n`)
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join('')}</urlset>
`
}

/** `_redirects` lines: a format's other spellings to its page, in every language */
export function aliasRedirects(content: Content): string {
  const lines: string[] = []
  for (const [alias, ext] of Object.entries(ALIASES).sort())
    if (content.byId.has(`formats/${ext}`) && !content.byId.has(`formats/${alias}`))
      lines.push(
        `${pathOf(`formats/${alias}`, 'en')} ${pathOf(`formats/${ext}`, 'en')} 301`,
        `/:lang${pathOf(`formats/${alias}`, 'en')} /:lang${pathOf(`formats/${ext}`, 'en')} 301`,
      )
  return lines.length
    ? `# the Help site's format spellings (docs/spec/help-site.md, URLs)\n${lines.join('\n')}\n`
    : ''
}
