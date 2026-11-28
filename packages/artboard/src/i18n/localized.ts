// SPDX-License-Identifier: Apache-2.0
// Derived from the design editor (Apache-2.0, same author).
import { templateName } from './template-names'

/**
 * Localized field accessor for template metadata: `i18n` (French and Chinese
 * descriptions and tags, names too) and the catalogue's names files (Traditional
 * Chinese, Spanish, Japanese and Korean names; see template-names.ts).
 */
export function localized<
  T extends {
    id?: string
    name: string
    description?: string
    tags: string[]
    i18n?: Record<string, { name?: string; tags?: string[]; description?: string }>
  },
>(meta: T, lang: string): { name: string; description?: string; tags: string[] } {
  const loc = lang === 'en' ? undefined : meta.i18n?.[lang]
  const name = (lang !== 'en' && meta.id && templateName(meta.id, lang)) || loc?.name
  return {
    name: name ?? meta.name,
    description: loc?.description ?? meta.description,
    tags: loc?.tags ?? meta.tags,
  }
}
