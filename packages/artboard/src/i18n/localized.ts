// SPDX-License-Identifier: Apache-2.0
// Derived from artboard (same author).

/** Localized field accessor for template metadata (template content exists in en, fr and zh). */
export function localized<
  T extends {
    name: string
    description?: string
    tags: string[]
    i18n?: Record<string, { name?: string; tags?: string[]; description?: string }>
  },
>(meta: T, lang: string): { name: string; description?: string; tags: string[] } {
  const loc = lang === 'en' ? undefined : meta.i18n?.[lang]
  if (!loc) return { name: meta.name, description: meta.description, tags: meta.tags }
  return {
    name: loc.name ?? meta.name,
    description: loc.description ?? meta.description,
    tags: loc.tags ?? meta.tags,
  }
}
