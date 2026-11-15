// SPDX-License-Identifier: Apache-2.0
// Types for translation-fonts.mjs (plain JavaScript, run by Node and bundled by the editors).

interface FontFamilies {
  [family: string]: { category: string; subsets: string[] }
}

export const LATIN_LANGS: string[]
export const FONT_MAP: Record<
  'zh' | 'zh-TW' | 'ja' | 'ko' | 'latin',
  { needs: string; byCategory: Record<string, string>; byFamily: Record<string, string> }
>
export function needsFont(
  family: string,
  text: string,
  lang: string,
  families: FontFamilies,
): boolean
export function mapFont(family: string, lang: string, families: FontFamilies): string
