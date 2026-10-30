// SPDX-License-Identifier: Apache-2.0
// The languages a template can be read in, for its preview's language list
// (docs/spec/shell.md, Home › Templates › Preview language).
import { LANGS } from '@gladoffice/i18n'
import { localized } from '../i18n/localized'
import type { Template, TemplateMeta } from '../types'
import { languageName } from '../utils/lang'

interface TemplateLanguage {
  /** a language code; the template's own one is `und` when the catalogue does not know it */
  code: string
  /** the template's own text, not a translation */
  original: boolean
}

const menuOrder = (code: string) => {
  const at = (LANGS as readonly string[]).indexOf(code)
  return at < 0 ? LANGS.length : at
}

/**
 * The template's own language first, then the translations its catalogue entry lists
 * (`tr`, which holds Traditional Chinese wherever it can be generated) in the language
 * menu's order. A Chinese template's Traditional Chinese is its own text converted, not
 * a translation: it is an original too, next to Simplified Chinese.
 */
export function templateLanguages(meta: Pick<TemplateMeta, 'lang' | 'tr'>): TemplateLanguage[] {
  const own = meta.lang || 'und'
  const tr = new Set(meta.tr ?? [])
  const originals = own === 'zh' && tr.has('zh-TW') ? [own, 'zh-TW'] : [own]
  const translated = [...tr]
    .filter((code) => !originals.includes(code))
    .sort((a, b) => menuOrder(a) - menuOrder(b))
  return [
    ...originals.map((code) => ({ code, original: true })),
    ...translated.map((code) => ({ code, original: false })),
  ]
}

/** The interface language when the template has it, else the template's own. */
export function defaultTemplateLanguage(
  meta: Pick<TemplateMeta, 'lang' | 'tr'>,
  uiLang: string,
): string {
  const offered = templateLanguages(meta)
  return offered.some((l) => l.code === uiLang) ? uiLang : offered[0]!.code
}

/**
 * A language's name in the interface language. Chinese is named by its script when both
 * are offered; alone, a Chinese original may be either script, so it is just Chinese.
 */
export function templateLanguageName(
  code: string,
  offered: readonly TemplateLanguage[],
  uiLang: string,
): string {
  const both = offered.some((l) => l.code === 'zh') && offered.some((l) => l.code === 'zh-TW')
  const shown = code === 'zh-TW' ? 'zh-Hant' : code === 'zh' && both ? 'zh-Hans' : code
  return languageName(shown, uiLang)
}

/**
 * The name, description and tags the preview shows in `lang`: the template's own
 * metadata in that language (the loaded template's once it is there: Home's cards carry
 * no tags), and the name of a translation it was loaded in when the metadata has none.
 */
export function previewTexts(
  meta: TemplateMeta,
  template: Template | null,
  lang: string,
): { name: string; description?: string; tags: string[] } {
  // a translation renames the loaded template: the catalogue keeps the original name
  const texts = localized(template ? { ...template, name: meta.name } : meta, lang)
  const translated = !!template && template.lang === lang && !!meta.tr?.includes(lang)
  return texts.name === meta.name && translated ? { ...texts, name: template.name } : texts
}
