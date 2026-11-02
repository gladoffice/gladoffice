// SPDX-License-Identifier: Apache-2.0
/**
 * The Google Fonts weights of every family a style prompt can name (docs/spec/stylepick.md
 * 8.1, Fonts), for the "Link Google Fonts" choice: `data/google-fonts.json`, family → the
 * weights Google serves, or null for a family that is not on Google Fonts (it is linked from
 * the GladOffice font site instead). Read from Google's family catalogue kept in the repo
 * (`packages/templates/tools/fonts/catalog.json`, written by fetch.mjs); never at runtime.
 *
 *   bun tools/prompts/google-fonts.ts           rewrite data/google-fonts.json
 *   bun tools/prompts/google-fonts.ts --live    also check the names against fonts.google.com
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FontValues } from '../../src/items/types'
import { ROOT, readJson } from '../lib/data'

/** the scripts a prompt names faces for (zh, ja, ko) */
export const PROMPT_SCRIPTS = { zh: 'zh-Hans', ja: 'ja', ko: 'ko' } as const

/** every family the font options name for a prompt: heading, body, accent and the CJK faces */
function promptFamilies(): string[] {
  const options = readJson<{ values: FontValues }[]>('data/items/fonts.json')
  const out = new Set<string>()
  for (const { values: v } of options) {
    for (const face of [v.heading, v.body, v.accent]) if (face) out.add(face.family)
    for (const script of Object.values(PROMPT_SCRIPTS))
      for (const face of [v.scripts[script].heading, v.scripts[script].body]) out.add(face.family)
  }
  return [...out].sort()
}

/** family → Google's weights, null where Google Fonts has no family of that exact name */
export function googleFonts(): Record<string, number[] | null> {
  const catalog = readJson<{ f: string; w: number[] }[]>('../templates/tools/fonts/catalog.json')
  const byName = new Map(catalog.map((c) => [c.f, c.w]))
  return Object.fromEntries(promptFamilies().map((f) => [f, byName.get(f) ?? null]))
}

export const GOOGLE_FONTS_FILE = 'data/google-fonts.json'
export const formatGoogleFonts = (map: Record<string, number[] | null>) =>
  '{\n' +
  Object.entries(map)
    .map(([k, v]) => ` ${JSON.stringify(k)}: ${JSON.stringify(v)}`)
    .join(',\n') +
  '\n}\n'

if (import.meta.main) {
  const map = googleFonts()
  writeFileSync(join(ROOT, GOOGLE_FONTS_FILE), formatGoogleFonts(map))
  const missing = Object.keys(map).filter((f) => !map[f])
  console.log(`${Object.keys(map).length} families, not on Google Fonts: ${missing.join(', ')}`)
  if (process.argv.includes('--live')) {
    const raw = await (await fetch('https://fonts.google.com/metadata/fonts')).text()
    const live = new Set(
      (
        JSON.parse(raw.replace(/^\)\]\}'/, '')) as { familyMetadataList: { family: string }[] }
      ).familyMetadataList.map((f) => f.family),
    )
    const wrong = Object.keys(map).filter((f) => !!map[f] !== live.has(f))
    console.log(
      wrong.length
        ? `differs from fonts.google.com: ${wrong.join(', ')}`
        : 'matches fonts.google.com',
    )
  }
}
