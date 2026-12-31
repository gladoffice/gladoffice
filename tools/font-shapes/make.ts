// SPDX-License-Identifier: Apache-2.0
/**
 * The shape descriptors of the hosted fonts (docs/spec/fonts.md, Identify a font), read from
 * the fonts themselves: `bun tools/font-shapes/make.ts` after a change of the fonts. It writes
 * packages/fonts/hosted/font-shapes/<sha>.bin, for the fonts' asset pack, and its name into
 * packages/fonts/src/identify/load.ts.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { FONT_CATALOG } from '../../packages/fonts/src/catalog'
import { HOSTED } from '../../packages/fonts/src/hosted'
import { valuesOf } from '../../packages/fonts/src/identify/describe'
import { drawnFont } from '../../packages/fonts/src/identify/drawn'
import {
  ALNUM,
  encodeShapes,
  LETTERS,
  type FaceShapes,
} from '../../packages/fonts/src/identify/shapes'

const faces: FaceShapes[] = []
for (const { f: family, w } of FONT_CATALOG) {
  const regular = w.includes(400) ? 400 : w[0]!
  const wanted = [
    { weight: regular, italic: false },
    ...(w.includes(700) && regular !== 700 ? [{ weight: 700, italic: false }] : []),
    ...(HOSTED[family]!.italic ? [{ weight: regular, italic: true }] : []),
  ]
  for (const face of wanted) {
    // a display font may lack a sign: its letters are described all the same
    const all = await drawnFont({ family, ...face }, LETTERS)
    const font = all ?? (await drawnFont({ family, ...face }, ALNUM))
    if (font) faces.push({ family, ...face, values: valuesOf(font, all ? LETTERS : ALNUM) })
    else console.warn(`left out: ${family} ${face.weight}${face.italic ? ' italic' : ''}`)
  }
}

const bytes = gzipSync(encodeShapes(faces), { level: 9 })
const name = `${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}.bin`
const folder = fileURLToPath(new URL('../../packages/fonts/hosted/font-shapes/', import.meta.url))
mkdirSync(folder, { recursive: true })
writeFileSync(folder + name, bytes)
const loader = fileURLToPath(new URL('../../packages/fonts/src/identify/load.ts', import.meta.url))
writeFileSync(
  loader,
  readFileSync(loader, 'utf8').replace(/SHAPES_FILE = '[^']*'/, () => `SHAPES_FILE = '${name}'`),
)
console.log(`${faces.length} faces, ${bytes.length} bytes: ${folder}${name}`)
process.exit(0)
