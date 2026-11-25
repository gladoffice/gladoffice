// SPDX-License-Identifier: Apache-2.0
/**
 * The published `.glad` JSON Schema (docs/spec/architecture.md, Site metadata) written once
 * as JSON to packages/artboard/src/export/glad-schema.json, so the web build's config reads
 * it as data: the schema's code reaches workspace packages that Node cannot load while Vite
 * loads its config. `bun run gen:glad-schema`; a test checks the file is current.
 */
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gladSchema } from '../packages/artboard/src/export/glad-schema'

export const OUT = fileURLToPath(
  new URL('../packages/artboard/src/export/glad-schema.json', import.meta.url),
)

if (import.meta.main) writeFileSync(OUT, `${JSON.stringify(gladSchema(), null, 2)}\n`)
