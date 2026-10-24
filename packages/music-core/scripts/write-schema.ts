// SPDX-License-Identifier: Apache-2.0
// Writes the published JSON Schema of .gladmusic (docs/spec/music.md, File format).
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gladmusicJsonSchema } from '../src/file'

const target = fileURLToPath(new URL('../schema/gladmusic-3.json', import.meta.url))
writeFileSync(target, `${JSON.stringify(gladmusicJsonSchema(), null, 2)}\n`)
console.log(`wrote ${target}`)
