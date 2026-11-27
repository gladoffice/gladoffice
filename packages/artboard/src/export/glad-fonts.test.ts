// SPDX-License-Identifier: Apache-2.0
// Embedded fonts in a .glad file (docs/spec/font-embedding.md, 5; docs/format/glad.md).
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import Ajv2020 from 'ajv/dist/2020'
import { toBase64 } from '@gladoffice/platform/base64'
import { embedGladFonts, readGlad, writeGlad } from './glad-package'
import { gladSchema } from './glad-schema'
import { FONT_EMBED_SCOPES, type FontEmbedSetting } from '@gladoffice/platform/font-embed'
import { createDocument, createText } from '../utils/factory'
import { packageOf } from '../../tests/glad-package-of'
import type { ArtboardDocument } from '../types'

const ttf = new Uint8Array(
  readFileSync(new URL('../../../ui/src/fonts/Carlito-Regular.ttf', import.meta.url)),
)
const SRC = `data:font/ttf;base64,${toBase64(ttf)}`
const NAME = `media/${createHash('sha256').update(ttf).digest('hex').slice(0, 16)}.ttf`

function fontDoc(): ArtboardDocument {
  const doc = createDocument({ name: 'Fonts', width: 800, height: 600 })
  doc.pages[0]!.elements.push(createText({ text: 'Hello', fontFamily: 'Test Sans' }))
  doc.fonts = {
    embed: true,
    scope: 'glyphs',
    files: [
      { family: 'Test Sans', style: 'regular', src: SRC },
      { family: 'Test Sans', style: 'bold', src: SRC },
    ],
  }
  return doc
}

const json = (bytes: Uint8Array) => JSON.parse(strFromU8(unzipSync(bytes)['document.json']!))
describe('.glad embedded fonts', () => {
  it('a .glad with embedded fonts stores them as hashed media and lists them in fonts', async () => {
    const bytes = await writeGlad(fontDoc())
    const files = unzipSync(bytes)
    // one file for the two faces with the same bytes, deflated like other uncompressed media
    expect(Object.keys(files).filter((name) => name.startsWith('media/'))).toEqual([NAME])
    expect(files[NAME]).toEqual(ttf)
    unzipSync(bytes, {
      filter: (file) => {
        if (file.name === NAME) expect(file.compression).toBe(8)
        return false
      },
    })
    const document = json(bytes)
    expect(document.schema).toBe(6)
    expect(document.fonts).toEqual({
      embed: true,
      scope: 'glyphs',
      files: [
        { family: 'Test Sans', style: 'regular', src: NAME },
        { family: 'Test Sans', style: 'bold', src: NAME },
      ],
    })
    // and read back as the same document
    expect((await readGlad(bytes)).fonts).toEqual(fontDoc().fonts)
    const validate = new Ajv2020({ strict: true, allowUnionTypes: true }).compile(gladSchema())
    expect(validate(document), JSON.stringify(validate.errors)).toBe(true)
    // the CLI's writer replaces the faces a file carries
    const setting: FontEmbedSetting = { embed: true, scope: 'font', families: ['Test Sans'] }
    const again = json(
      await embedGladFonts(
        bytes,
        [{ family: 'Test Sans', style: 'italic', bytes: ttf, stored: false }],
        setting,
      ),
    )
    expect(again.fonts).toEqual({
      embed: true,
      scope: 'font',
      families: ['Test Sans'],
      files: [{ family: 'Test Sans', style: 'italic', src: NAME }],
    })
  })

  it('a .glad whose font setting says nothing writes no fonts', async () => {
    const doc = fontDoc()
    for (const scope of [undefined, 'glyphs'] as const) {
      doc.fonts = { embed: false, scope }
      const document = json(await writeGlad(doc))
      expect(document.schema).toBe(6)
      expect(document.fonts).toBeUndefined()
    }
    // turned off with a choice kept: written
    doc.fonts = { embed: false, scope: 'glyphs', families: ['Test Sans'] }
    expect(json(await writeGlad(doc))).toMatchObject({ schema: 6, fonts: doc.fonts })
    doc.fonts = { embed: false, scope: 'slices' }
    expect(json(await writeGlad(doc)).fonts).toEqual(doc.fonts)
  })

  it('a .glad keeps its font scope, and an earlier subset flag reads as a scope', async () => {
    const doc = fontDoc()
    for (const scope of FONT_EMBED_SCOPES) {
      doc.fonts = { ...doc.fonts!, scope }
      const bytes = await writeGlad(doc)
      expect(json(bytes).fonts.scope).toBe(scope)
      expect((await readGlad(bytes)).fonts).toEqual(doc.fonts)
    }

    const document = {
      schema: 6,
      name: 'Earlier fonts',
      width: 800,
      height: 600,
      pages: [{ id: 'p', elements: [] }],
    }
    for (const subset of [false, true, undefined]) {
      const earlier = { embed: true, subset }
      const expected = { embed: true, scope: subset === false ? 'font' : 'glyphs' }
      const opened = await readGlad(packageOf({ ...document, fonts: earlier }))
      expect(opened.fonts).toEqual(expected)
      expect(json(await writeGlad(opened)).fonts).toEqual(expected)
      doc.fonts = earlier
      expect(json(await writeGlad(doc)).fonts).toEqual(expected)
    }
    const subset = false
    const both = { embed: true, scope: 'slices', subset }
    const opened = await readGlad(packageOf({ ...document, fonts: both }))
    expect(opened.fonts).toEqual({ embed: true, scope: 'slices' })
  })

  it('fonts are read, a malformed face dropped, and another schema is refused', async () => {
    const document = {
      schema: 6,
      name: 'F',
      width: 10,
      height: 10,
      pages: [{ id: 'p', elements: [] }],
      fonts: { embed: true, files: [{ family: 'X', style: 'oblique', src: SRC }] },
    }
    // a malformed face is dropped, the setting stays
    expect((await readGlad(packageOf(document))).fonts).toEqual({ embed: true, scope: 'glyphs' })
    await expect(readGlad(packageOf({ ...document, schema: 7 }))).rejects.toThrow(
      'This design was made with a newer GladOffice (file schema 7; this version reads 6). Update GladOffice to open it.',
    )
    await expect(readGlad(packageOf({ ...document, schema: 5 }))).rejects.toThrow(
      'Not a valid .glad design file: schema is not 6',
    )
  })
})
