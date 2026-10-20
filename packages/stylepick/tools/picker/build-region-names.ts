// SPDX-License-Identifier: Apache-2.0
/**
 * bun tools/picker/build-region-names.ts — data/region-names.json: each UN M49 sub-region's name
 * in every interface language, taken once from Intl.DisplayNames and committed, so the picker
 * files (and their data hash) do not change with the ICU of the machine that builds them.
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { LANGS } from '@gladoffice/i18n'
import { ROOT, readJson } from '../lib/data'

const ids = Object.keys(
  readJson<{ regions: Record<string, string[]> }>('data/regions.json').regions,
)
const names = Object.fromEntries(
  LANGS.map((lang) => {
    const display = new Intl.DisplayNames([lang === 'zh-TW' ? 'zh-Hant-TW' : lang], {
      type: 'region',
    })
    return [lang, Object.fromEntries(ids.map((id) => [id, display.of(id) ?? id]))]
  }),
)
writeFileSync(join(ROOT, 'data/region-names.json'), JSON.stringify(names, null, 1) + '\n')
console.log(`wrote ${ids.length} region names in ${LANGS.length} languages`)
