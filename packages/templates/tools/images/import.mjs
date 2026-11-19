#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
/**
 * Register an image an AI generated natively (the agent's own image tool, ChatGPT,
 * Gemini, Midjourney…) or a CC0 file. Converts to WebP within budget.
 *   node tools/images/import.mjs <file.png|jpg|webp> --name <slug> --kind photo \
 *     --generator "<tool/model>" --prompt "<exact prompt>" --author "<model>" \
 *     [--license CC0-1.0] [--method native] [--description "…"] [--force]
 */
import { readFileSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { newPictureName } from '../../scripts/picture-sites.mjs'
import { assertNewName, encodeWebp, parseArgs, registerAsset, today } from './lib.mjs'

const a = parseArgs(process.argv.slice(2))
const file = a._[0]
for (const k of ['name', 'kind', 'generator', 'prompt', 'author'])
  if (!file || !a[k]) {
    console.error(
      `missing --${k}\nusage: import.mjs <file> --name <slug> --kind <kind> --generator "<tool>" --prompt "<prompt>" --author "<model>"`,
    )
    process.exit(2)
  }
const name = newPictureName(`${a.name}.webp`)
assertNewName(name, { force: !!a.force })
const mime = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
}[extname(file).toLowerCase()]
if (!mime) throw new Error('only png/jpg/webp inputs')
const webp = await encodeWebp(readFileSync(resolve(file)), { mime })
const entry = registerAsset(
  name,
  webp,
  {
    kind: a.kind,
    method: a.method ?? 'native',
    generator: a.generator,
    prompt: a.prompt,
    author: a.author,
    license: a.license ?? 'CC0-1.0',
    createdAt: today(),
    ...(a.description ? { description: a.description } : {}),
  },
  { force: !!a.force },
)
console.log(
  `✓ ${name} ${entry.width}×${entry.height} ${(entry.bytes / 1024).toFixed(0)} KB → "src": "asset:${name}"`,
)
