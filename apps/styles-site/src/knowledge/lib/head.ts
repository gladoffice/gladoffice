// SPDX-License-Identifier: Apache-2.0
// A page's addresses for search engines (docs/spec/knowledge-site.md, Languages): a translated
// page has its own canonical and lists English, x-default and exactly the translated
// languages; a fallback page's canonical is the English page and it lists none.
import type { KnowledgeLang } from './content'
import { pathOf } from './links'
import { hreflangOf } from '../../lib/seo'

export function headLinks(
  id: string,
  lang: KnowledgeLang,
  /** the languages with their own file for this page, English first */
  languages: readonly KnowledgeLang[],
  absolute: (path: string) => string,
): { translated: boolean; canonical: string; alternates: { hreflang: string; href: string }[] } {
  const translated = languages.includes(lang)
  return {
    translated,
    canonical: absolute(pathOf(id, translated ? lang : 'en')),
    alternates: translated
      ? [
          ...languages.map((l) => ({ hreflang: hreflangOf(l), href: absolute(pathOf(id, l)) })),
          { hreflang: 'x-default', href: absolute(pathOf(id, 'en')) },
        ]
      : [],
  }
}
