// SPDX-License-Identifier: Apache-2.0
import type { Lang } from '@gladoffice/i18n'
import { optimizeEnglish, type OptimizeKey } from './en'

export type OptimizeStrings = Record<OptimizeKey, string>

/** The panel's strings in a language (English for English); only bundled files load. */
export async function loadOptimizeStrings(lang: Lang): Promise<OptimizeStrings> {
  if (lang === 'en') return optimizeEnglish
  return ((await import(`./${lang}.ts`)) as { default: OptimizeStrings }).default
}

export { optimizeEnglish }
