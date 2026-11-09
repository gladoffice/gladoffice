// SPDX-License-Identifier: MIT
// Types for detect-lang.mjs (plain JavaScript, run by Node and bundled by the editors).

/** an ISO 639-1 code, or 'und' when there is too little text to tell */
export function detectLanguage(text: string, japaneseFont?: boolean): string
export function templateText(template: { pages: { elements: unknown[] }[] }): string
export function detectTemplateLanguage(
  template: { lang?: string; pages: { elements: unknown[] }[] },
  families: Record<string, { subsets: string[] }>,
): string
/** the language an HTML export declares: the text's, else `fallback` (the interface's) */
export function documentLanguage(
  text: string,
  fallback: string,
): { lang: string; dir: 'ltr' | 'rtl' }
export function photoCount(template: { pages: { elements: unknown[] }[] }): number
export function imageCount(template: { pages: { elements: unknown[] }[] }): number
export function artworkKinds(
  template: { pages: { elements: unknown[] }[] },
  kindOf: (name: string) => string | undefined,
): Set<string>
export function pageKinds(template: { pages: { role?: string; elements: unknown[] }[] }): string[]
