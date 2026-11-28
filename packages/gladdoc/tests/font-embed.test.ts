// SPDX-License-Identifier: Apache-2.0
// docs/spec/font-embedding.md, section 5 (.gladdoc): embedded fonts travel through the codec.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildBlankDocx } from '@gladoffice/docx-engine'
import { embedDocxFonts, readDocxFontEmbedding } from '@gladoffice/docs-core/font-embed/docx'
import { docxToGladdoc, gladdocToDocx, packGladdoc, unpackGladdoc } from '../src/index'

const font = (name: string) =>
  new Uint8Array(readFileSync(join(__dirname, `../../ui/src/fonts/${name}.ttf`)))
const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b))

describe('.gladdoc font embedding', () => {
  it('a docx with embedded fonts round-trips through gladdoc with its font parts and settings', async () => {
    const regular = font('Carlito-Regular')
    const bold = font('Carlito-Bold')
    const docx = await embedDocxFonts(
      await buildBlankDocx({}),
      [
        { family: 'Test Sans', style: 'regular', bytes: regular, stored: false },
        { family: 'Test Sans', style: 'bold', bytes: bold, stored: false },
      ],
      { embed: true, scope: 'characters', families: ['Test Sans'] },
    )
    const files = docxToGladdoc(docx)
    // the obfuscated faces are media files, carried as they are
    expect([...files.keys()].filter((name) => name.endsWith('.odttf'))).toHaveLength(2)
    const back = gladdocToDocx(unpackGladdoc(packGladdoc(files)))
    const before = readDocxFontEmbedding(docx)
    const after = readDocxFontEmbedding(back)
    expect(after.setting).toEqual(before.setting)
    expect(after.stored.map((f) => [f.family, f.style])).toEqual([
      ['Test Sans', 'regular'],
      ['Test Sans', 'bold'],
    ])
    expect(same(after.stored[0].bytes, regular)).toBe(true)
    expect(same(after.stored[1].bytes, bold)).toBe(true)
  })

  it('Used slices survives a round trip through gladdoc', async () => {
    const docx = await embedDocxFonts(
      await buildBlankDocx({}),
      [{ family: 'Test Sans', style: 'regular', bytes: font('Carlito-Regular'), stored: false }],
      { embed: true, scope: 'slices', families: ['Test Sans'] },
    )
    const back = gladdocToDocx(unpackGladdoc(packGladdoc(docxToGladdoc(docx))))
    expect(readDocxFontEmbedding(back).setting.scope).toBe('slices')
  })
})
