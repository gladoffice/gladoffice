// SPDX-License-Identifier: Apache-2.0
// Writes the hidden-data fixtures (tests/hidden-fixtures.ts) to tests/fixtures/ for the
// CLI tests and the E2E specs: `bun run --filter @gladoffice/ooxml-repair generate:hidden`.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { hiddenDocx, hiddenPptx, hiddenXlsx } from '../tests/hidden-fixtures'
import { withOldContent } from '../tests/old-content-fixture'

const dir = join(import.meta.dirname, '..', 'tests', 'fixtures')
mkdirSync(dir, { recursive: true })
writeFileSync(join(dir, 'hidden-data.docx'), hiddenDocx())
writeFileSync(join(dir, 'hidden-data.xlsx'), hiddenXlsx())
writeFileSync(join(dir, 'hidden-data.pptx'), hiddenPptx())
writeFileSync(join(dir, 'hidden-data.docm'), hiddenDocx({ macros: true }))
writeFileSync(join(dir, 'old-content.docx'), withOldContent(hiddenDocx()))
writeFileSync(join(dir, 'old-content.xlsx'), withOldContent(hiddenXlsx()))
writeFileSync(join(dir, 'old-content.pptx'), withOldContent(hiddenPptx()))
