// SPDX-License-Identifier: Apache-2.0
import type { Lang } from '@gladoffice/i18n'
import { optimizeEnglish, type OptimizeKey } from './en'

export type OptimizeStrings = Record<OptimizeKey, string>

// One static import per language, so the build bundles each as a lazy chunk.
const LOADERS: Record<Exclude<Lang, 'en'>, () => Promise<{ default: OptimizeStrings }>> = {
  ar: () => import('./ar'),
  cs: () => import('./cs'),
  de: () => import('./de'),
  es: () => import('./es'),
  fr: () => import('./fr'),
  he: () => import('./he'),
  hi: () => import('./hi'),
  id: () => import('./id'),
  it: () => import('./it'),
  ja: () => import('./ja'),
  ko: () => import('./ko'),
  ms: () => import('./ms'),
  nl: () => import('./nl'),
  pl: () => import('./pl'),
  pt: () => import('./pt'),
  ru: () => import('./ru'),
  th: () => import('./th'),
  vi: () => import('./vi'),
  zh: () => import('./zh'),
  // generated from zh.ts by tools/zh-tw.mjs
  'zh-TW': () => import('./zh-TW'),
}

/** The panel's strings in a language (English for English), loaded when first shown. */
export async function loadOptimizeStrings(lang: Lang): Promise<OptimizeStrings> {
  if (lang === 'en') return optimizeEnglish
  return (await LOADERS[lang]()).default
}

export { optimizeEnglish }
