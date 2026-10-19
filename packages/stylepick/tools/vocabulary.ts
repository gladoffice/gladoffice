// SPDX-License-Identifier: Apache-2.0
/** bun run stylepick:vocabulary — writes packages/templates/styles/ from packages/stylepick/data/. */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from './lib/data'
import { buildVocabulary } from './lib/vocabulary'

for (const [rel, text] of buildVocabulary(ROOT))
  writeFileSync(join(ROOT, '../templates/styles', rel), text)
console.log('wrote packages/templates/styles/')
