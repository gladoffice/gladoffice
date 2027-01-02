// SPDX-License-Identifier: MIT
// Types for build-translations.mjs (Node: the build, build-index and tools/translations.mjs).
import type { FontFamilies, TemplateTranslation } from './translations-core.mjs'

export const TEMPLATES_ROOT: string
export function readFamilies(): Record<
  string,
  { category: string; subsets: string[]; weights: number[] }
>
export function readTemplate(
  id: string,
  root?: string,
): {
  id: string
  name: string
  lang?: string
  description?: string
  tags?: string[]
  i18n?: Record<
    string,
    { name?: string; description?: string; tags?: string[]; source?: Record<string, string> }
  >
  pages: { id: string; elements: unknown[] }[]
}
export function translationPath(lang: string, id: string, root?: string): string
export function readTranslation(lang: string, id: string, root?: string): TemplateTranslation | null
/** What is wrong in a template's stored translations, in every reader language. */
export function storedProblems(template: object, families?: FontFamilies, root?: string): string[]
export function translatedIds(lang: string, root?: string): Promise<string[]>
export function chineseConverters(): Promise<{
  toTw: (s: string) => string
  cnToTw: (s: string) => string
  twToCn: (s: string) => string
}>
export function isSimplifiedTemplate(template: unknown): Promise<boolean>
/** Why a template breaks the rule that Chinese is written in Simplified Chinese; [] when it keeps it. */
export function chineseScriptProblems(
  template: unknown,
  families?: Record<string, { category: string; subsets: string[] }>,
): Promise<string[]>
export function translationLangs(template: unknown, root?: string): Promise<string[]>
export function readerTranslation(
  template: unknown,
  lang: string,
  root?: string,
  families?: Record<string, { category: string; subsets: string[] }>,
): Promise<TemplateTranslation | null>
export function buildTranslations(options?: {
  root?: string
  out?: string
}): Promise<Record<string, number>>
/** Vite plugin: shards before a build or dev server, again when a translation changes. */
export function translationsPlugin(): import('vite').Plugin
