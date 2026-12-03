// SPDX-License-Identifier: Apache-2.0
// Document properties › Info in a .glad file (docs/spec/document-info.md; docs/format/glad.md,
// Info): the common metadata and Office's three fields, minor 0's names moved, the minor.
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import Ajv2020 from 'ajv/dist/2020'
import { readGlad, writeGlad } from './glad-package'
import { gladSchema } from './glad-schema'
import { newNotes } from './glad-files'
import { createDocument } from '../utils/factory'
import { packageOf } from '../../tests/glad-package-of'

const json = (bytes: Uint8Array) => JSON.parse(strFromU8(unzipSync(bytes)['document.json']!))
const validate = new Ajv2020({ strict: true, allowUnionTypes: true }).compile(gladSchema())
const plain = (info: unknown, minor?: number) => ({
  schema: 6,
  ...(minor === undefined ? {} : { minor }),
  name: 'I',
  width: 10,
  height: 10,
  pages: [{ id: 'p', elements: [] }],
  info,
})

describe('.glad Info', () => {
  it('a .glad with info writes it and reads it back', async () => {
    const doc = createDocument({ name: 'Info', width: 800, height: 600 })
    doc.info = {
      title: 'Spring menu',
      description: 'Dishes\nand prices',
      keywords: ['menu', 'spring, summer'],
      authors: [
        { name: 'Ann Lee' },
        { name: 'Bo Chen', role: 'illustrator' },
        { name: 'X', role: 'voice' },
      ],
      license: 'CC-BY-4.0',
      licenseText: 'Free to share',
      source: 'https://example.org',
      language: ['en', 'zh-Hans'],
      subject: '',
      company: 'Lee & Chen',
    }
    const bytes = await writeGlad(doc)
    const document = json(bytes)
    expect(document.schema).toBe(6)
    // empty fields are not written; the fields in their order
    const { subject: _, ...written } = doc.info
    expect(document.info).toEqual(written)
    expect(Object.keys(document.info)).toEqual(Object.keys(written))
    expect((await readGlad(bytes)).info).toEqual(written)
    expect(validate(document), JSON.stringify(validate.errors)).toBe(true)
  })

  it('a .glad with an empty info writes none', async () => {
    const doc = createDocument({ name: 'Plain', width: 800, height: 600 })
    doc.info = { title: '', authors: [], keywords: [''] }
    const document = json(await writeGlad(doc))
    expect(document.schema).toBe(6)
    expect(document.info).toBeUndefined()
    expect(document).not.toHaveProperty('minor')
  })

  it('a malformed info is dropped', async () => {
    const notes = newNotes()
    const read = async (info: unknown) => (await readGlad(packageOf(plain(info)), notes)).info
    expect(
      await read({
        title: 'T',
        subject: 7,
        category: '',
        license: 'MIT OR',
        language: ['en', 'not a tag'],
        authors: [{ name: '' }, { name: 'Ann', role: '<b>' }],
        other: 'x',
      }),
    ).toEqual({ title: 'T', authors: [{ name: 'Ann' }], language: ['en'] })
    // design check names what was dropped
    expect(notes.resets).toContain('document.json: info.license: "MIT OR" was dropped')
    expect(await read('T')).toBeUndefined()
    expect(await read({ title: '' })).toBeUndefined()
  })

  it('a .glad of minor 0 has its author, keywords and comments moved', async () => {
    const notes = newNotes()
    const doc = await readGlad(
      packageOf(
        plain({
          title: 'Old',
          author: 'Ann Lee; Bo Chen',
          keywords: 'menu, spring; food',
          comments: 'Notes',
          company: 'Acme',
        }),
      ),
      notes,
    )
    expect(doc.info).toEqual({
      title: 'Old',
      description: 'Notes',
      keywords: ['menu', 'spring', 'food'],
      authors: [{ name: 'Ann Lee' }, { name: 'Bo Chen' }],
      company: 'Acme',
    })
    // a move is no reset and no unknown key
    expect(notes.resets).toEqual([])
    expect(notes.unknown).toEqual([])
    // the next save writes only the new fields, as minor 1
    const document = json(await writeGlad(doc))
    expect(document.info).toEqual(doc.info)
    expect(document.minor).toBe(1)
    expect(validate(document), JSON.stringify(validate.errors)).toBe(true)
    // a newer field wins over the older name
    const both = await readGlad(packageOf(plain({ description: 'New', comments: 'Old' }, 1)))
    expect(both.info).toEqual({ description: 'New' })
  })

  it('info with a field minor 0 lacked makes the file minor 1', async () => {
    const minorOf = async (info: Record<string, unknown>) => {
      const doc = createDocument({ name: 'M', width: 100, height: 100 })
      doc.info = info
      return json(await writeGlad(doc)).minor
    }
    // minor 0's fields: no minor
    expect(
      await minorOf({ title: 'T', subject: 'S', category: 'C', company: 'Co' }),
    ).toBeUndefined()
    for (const info of [
      { description: 'D' },
      { keywords: ['k'] },
      { authors: [{ name: 'A' }] },
      { license: 'MIT' },
      { licenseText: 'L' },
      { source: 'S' },
      { language: ['en'] },
    ])
      expect(await minorOf(info), JSON.stringify(info)).toBe(1)
    // and a file of minor 1 opens editable here
    const notes = newNotes()
    await readGlad(packageOf(plain({ license: 'MIT' }, 1)), notes)
    expect(notes.newer).toBeUndefined()
  })
})
