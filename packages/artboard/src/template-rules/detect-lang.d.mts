// SPDX-License-Identifier: Apache-2.0
// Types for detect-lang.mjs (plain JavaScript, run by Node and bundled by the editors).

/** an ISO 639-1 code, or 'und' when there is too little text to tell */
export function detectLanguage(text: string, japaneseFont?: boolean): string
/** the language an HTML export declares: the text's, else `fallback` (the interface's) */
export function documentLanguage(
  text: string,
  fallback: string,
): { lang: string; dir: 'ltr' | 'rtl' }
