// SPDX-License-Identifier: Apache-2.0
/**
 * The published `.gladmusic` JSON Schema (docs/spec/music/format-ops.md, File format) written
 * once as JSON to packages/music-core/src/file-schema.json, so the web build's config reads it
 * as data: the schema's code reaches workspace packages that Node cannot load while Vite loads
 * its config. `bun run gen:gladmusic-schema`; a test checks the file is current.
 */
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gladmusicSchema } from '../packages/music-core/src/file-schema'

export const OUT = fileURLToPath(
  new URL('../packages/music-core/src/file-schema.json', import.meta.url),
)

if (import.meta.main) writeFileSync(OUT, `${JSON.stringify(gladmusicSchema(), null, 2)}\n`)
