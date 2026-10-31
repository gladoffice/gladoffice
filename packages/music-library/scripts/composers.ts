// SPDX-License-Identifier: Apache-2.0
/**
 * Composer names (docs/spec/music-library.md, Composer names):
 *
 *   bun scripts/composers.ts
 *
 * Writes `composers/i18n/zh-TW.json` from `zh.json` with the interface's converter;
 * Traditional Chinese is never translated.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
// the interface's converter, in template-text mode (a path outside its dictionaries)
import { toTraditional } from '../../../tools/zh-tw.mjs'
import type { ComposerRegistry, ComposerTranslations } from '../src/composers'
import { PACKAGE } from './names'

export const COMPOSERS = join(PACKAGE, 'composers')

export function readRegistry(root = COMPOSERS): ComposerRegistry {
  return JSON.parse(readFileSync(join(root, 'composers.json'), 'utf8')) as ComposerRegistry
}

/** The zh-TW names, converted from zh. */
export function traditionalComposers(zh: ComposerTranslations): ComposerTranslations {
  const path = 'packages/music-library/composers/i18n/zh.json'
  const composers: ComposerTranslations['composers'] = {}
  // in a transliterated name U+91CC is a sound, never U+88E1 ("inside"), which the converter writes
  const convert = (name: string) => toTraditional(name, path).replaceAll('裡', '里')
  for (const [id, [full, short]] of Object.entries(zh.composers))
    composers[id] = [convert(full), convert(short)]
  return { license: zh.license, composers }
}

/** A translations file as the repository keeps it: one composer per line. */
export function composersJson(file: ComposerTranslations): string {
  const lines = Object.entries(file.composers).map(
    ([id, names]) =>
      `    ${JSON.stringify(id)}: [${names.map((n) => JSON.stringify(n)).join(', ')}]`,
  )
  return `{\n  "license": ${JSON.stringify(file.license)},\n  "composers": {\n${lines.join(',\n')}\n  }\n}\n`
}

if (import.meta.main) {
  const zh = JSON.parse(
    readFileSync(join(COMPOSERS, 'i18n', 'zh.json'), 'utf8'),
  ) as ComposerTranslations
  writeFileSync(join(COMPOSERS, 'i18n', 'zh-TW.json'), composersJson(traditionalComposers(zh)))
  console.log('composers/i18n/zh-TW.json written')
}
