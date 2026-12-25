// SPDX-License-Identifier: Apache-2.0
import { fallbackText } from './fallback'
import { HOSTED } from './hosted'
import { sfntBytes, type SfntFace, type SfntResult } from './sfnt-bytes'

/**
 * The script fallbacks the Docs and Sheets PDF exports embed (docs/spec/fonts.md, Script
 * fallback): Arabic, Thai and Devanagari. The others need none: Liberation, which both
 * exports try, draws Hebrew, Greek and Cyrillic, and each export has its own CJK fallback.
 */
const SCRIPT_FAMILIES = ['Noto Sans Arabic', 'Noto Sans Thai', 'Noto Sans Devanagari']
/** spares plain text the script lookup: Arabic to Thai, Hangul, the Arabic presentation forms */
const MAY_NEED = /[\u0600-\u0eff\u1100-\u11ff\u3130-\u318f\ua960-\ud7ff\ufb50-\ufdff\ufe70-\ufeff]/

type BytesOf = (family: string, weight: number, text: string) => Promise<SfntResult>

/**
 * Collects a document's text, then gives the faces that draw its scripts (without such text,
 * no request). `more` names fallbacks the export has no other face for.
 */
export function scriptFaces(bytesOf: BytesOf = sfntBytes, more: readonly string[] = []) {
  const regular = new Map<string, Set<string>>()
  const heavy = new Map<string, Set<string>>()
  return {
    add(text: string, bold: boolean): void {
      if (MAY_NEED.test(text)) fallbackText(text, bold ? heavy : regular)
    },
    async faces(): Promise<{ face: SfntFace; bold: boolean }[]> {
      const wanted = [regular, heavy].flatMap((texts, i) =>
        [...SCRIPT_FAMILIES, ...more].flatMap((family) => {
          const chars = texts.get(family)
          const bold = i === 1 && HOSTED[family]!.weights.some((weight) => weight >= 600)
          return chars ? [{ family, text: [...chars].join(''), bold }] : []
        }),
      )
      const results = await Promise.all(
        wanted.map(async ({ family, text, bold }) => {
          const result = await bytesOf(family, bold ? 700 : 400, text)
          return result.ok ? result.faces.map((face) => ({ face, bold })) : []
        }),
      )
      return results.flat()
    },
  }
}
