// SPDX-License-Identifier: Apache-2.0
/**
 * The shape descriptors of the hosted fonts (docs/spec/fonts.md, Identify a font), read from
 * the fonts themselves: `bun tools/font-shapes/make.ts` after a change of the fonts. It writes
 * packages/fonts/src/identify/font-shapes.bin, which is in git.
 */
import { writeFileSync } from 'node:fs'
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
const file = fileURLToPath(
  new URL('../../packages/fonts/src/identify/font-shapes.bin', import.meta.url),
)
writeFileSync(file, bytes)
console.log(`${faces.length} faces, ${bytes.length} bytes: ${file}`)
process.exit(0)
