// SPDX-License-Identifier: Apache-2.0
// Writes the brush's bitmap tips and papers into src/brush/media/ (docs/spec/image-editor.md,
// Brush engine › Tip masks): `bun run --filter @gladoffice/image-editor brush-media`.
// With `--sheet <dir>` it also writes a contact sheet of every tip, paper and preset there.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PAPER_IDS, TIP_IDS, mediaFiles } from '../src/brush/media'
import { drawPaper, drawTip } from '../src/brush/draw-media'
import { contactSheet, encodeGray } from './brush-media/sheet'

const dir = fileURLToPath(new URL('../src/brush/media/', import.meta.url))
mkdirSync(dir, { recursive: true })
for (const id of TIP_IDS)
  drawTip(id).forEach((m, i) => writeFileSync(join(dir, mediaFiles(id)[i]!), encodeGray(m)))
for (const id of PAPER_IDS) writeFileSync(join(dir, mediaFiles(id)[0]!), encodeGray(drawPaper(id)))

const sheet = process.argv.indexOf('--sheet')
if (sheet > 0) {
  const out = process.argv[sheet + 1]!
  mkdirSync(out, { recursive: true })
  for (const [name, bytes] of contactSheet()) writeFileSync(join(out, name), bytes)
}
