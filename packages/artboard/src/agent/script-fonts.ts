// SPDX-License-Identifier: Apache-2.0
/**
 * Fonts follow the script (docs/spec/ai.md, Writing it out): a written text whose family
 * does not draw its script takes the family the template translations take for that
 * language, or the script's fallback. Works on immer drafts and plain pages.
 */
import manifest from '@gladoffice/fonts/hosted/manifest.json'
import { SCRIPTS, scriptRuns } from '../../../fonts/src/scripts.mjs'
import { mapFont, needsFont } from '../template-rules/translation-fonts.mjs'
import type { CanvasElement, Page } from '../types'

type Families = Record<string, { subsets: string[]; category: string }>
const families = (manifest as unknown as { families: Families }).families

const KANA = /\p{Script=Hiragana}|\p{Script=Katakana}/u
const HANGUL = /\p{Script=Hangul}/u
const HAN = /\p{Script=Han}/u

/** the family `text` set in `family` should take instead, or null when it draws it */
export function scriptFamily(family: string, text: string): string | null {
  const meta = families[family]
  // a device font has no script data here: it stays
  if (!meta || !/\p{L}/u.test(text)) return null
  const lang = KANA.test(text) ? 'ja' : HANGUL.test(text) ? 'ko' : HAN.test(text) ? 'zh' : null
  if (lang) return needsFont(family, text, lang, families) ? mapFont(family, lang, families) : null
  // another script: only when the family draws none of the letters (the validator's rule)
  const runs = scriptRuns(meta.subsets, text)
  if (runs.some((r) => r.fallback === null && /\p{L}/u.test(r.text))) return null
  const missing = runs.find((r) => r.fallback && /\p{L}/u.test(r.text))?.fallback
  return missing && SCRIPTS.some((s) => s.fallback === missing) ? missing : null
}

/** Give every text of `pages` a family that draws its script; the changes, counted. */
export function fitScriptFonts(
  pages: Pick<Page, 'elements'>[],
): { from: string; to: string; count: number }[] {
  const changes = new Map<string, { from: string; to: string; count: number }>()
  const note = (from: string, to: string) => {
    const key = `${from}\u0000${to}`
    const change = changes.get(key) ?? { from, to, count: 0 }
    change.count++
    changes.set(key, change)
  }
  const visit = (list: CanvasElement[]) => {
    for (const el of list) {
      if (el.type === 'group') visit(el.children)
      if (el.type !== 'text') continue
      const own = scriptFamily(el.fontFamily, el.text)
      if (own) {
        note(el.fontFamily, own)
        el.fontFamily = own
      }
      for (const p of el.paragraphs ?? [])
        for (const run of p.runs) {
          if (!run.fontFamily) continue
          const to = scriptFamily(run.fontFamily, run.text)
          if (!to) continue
          note(run.fontFamily, to)
          run.fontFamily = to
        }
    }
  }
  for (const page of pages) visit(page.elements)
  return [...changes.values()]
}
