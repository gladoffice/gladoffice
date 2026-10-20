// SPDX-License-Identifier: Apache-2.0
/** Checks one font pairing option against the GladOffice font catalogue (docs/spec/stylepick.md 4.2). */
import { FONT_CATALOG, cjkStyleOf } from '@gladoffice/fonts'
import type { ValueCheck } from '../lib/items'

export const SCRIPTS = {
  'zh-Hans': 'chinese-simplified',
  'zh-Hant': 'chinese-traditional',
  ja: 'japanese',
  ko: 'korean',
  arabic: 'arabic',
  hebrew: 'hebrew',
  devanagari: 'devanagari',
  thai: 'thai',
  cyrillic: 'cyrillic',
  greek: 'greek',
} as const
export type Script = keyof typeof SCRIPTS
const CJK = new Set<Script>(['zh-Hans', 'zh-Hant', 'ja', 'ko'])

interface Face {
  family: string
  weight: number
}
const byFamily = new Map(FONT_CATALOG.map((f) => [f.f, f]))

export const checkFonts: ValueCheck = (values, err) => {
  const v = values as {
    heading: Face
    body: Face
    accent?: Face
    scripts?: Partial<Record<Script, { heading: Face; body: Face }>>
  }
  const face = (where: string, f: Face | undefined, subset = 'latin', cjk = false) => {
    const info = f && byFamily.get(f.family)
    if (!f || !info) return err(`${where}: ${f?.family} is not in the font catalogue`)
    if (!info.w.includes(f.weight)) err(`${where}: ${f.family} has no weight ${f.weight}`)
    if (!info.s.includes(subset)) err(`${where}: ${f.family} has no ${subset} subset`)
    if (cjk && !cjkStyleOf(f.family)) err(`${where}: ${f.family} has no CJK style class`)
  }
  face('heading', v.heading)
  face('body', v.body)
  if (v.accent) face('accent', v.accent)
  if (v.heading?.family === v.body?.family && v.heading?.weight === v.body?.weight)
    err('heading and body are the same face')
  for (const script of Object.keys(SCRIPTS) as Script[])
    if (!v.scripts?.[script]) err(`scripts.${script}: missing`)
  for (const [script, pair] of Object.entries(v.scripts ?? {}) as [
    Script,
    { heading: Face; body: Face },
  ][]) {
    const subset = SCRIPTS[script]
    if (!subset) {
      err(`scripts.${script}: unknown script`)
      continue
    }
    face(`scripts.${script}.heading`, pair.heading, subset, CJK.has(script))
    face(`scripts.${script}.body`, pair.body, subset, CJK.has(script))
  }
}
