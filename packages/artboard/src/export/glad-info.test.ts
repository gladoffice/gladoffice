// SPDX-License-Identifier: Apache-2.0
// Document properties › Info in a .glad file (docs/spec/document-info.md; docs/format/glad.md,
// Info): the common metadata and Office's three fields, read tolerantly.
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
const plain = (info: unknown) => ({
  schema: 6,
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

  it('a .glad saved with the language en-USA opens with it', async () => {
    const file = packageOf(plain({ language: ['en-USA'] }))
    validate(json(file))
    expect(validate.errors).toBeNull()
    expect((await readGlad(file)).info).toEqual({ language: ['en-USA'] })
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

  it("Office's three: a value XML cannot hold is dropped, a long one cut at a whole character", async () => {
    const read = async (info: unknown) => (await readGlad(packageOf(plain(info)), newNotes())).info
    // 4,095 characters, then an emoji whose halves would be split at 4,096
    const long = `${'x'.repeat(4095)}😀`
    expect(
      await read({ title: 'T', subject: 'a\u0002b', category: 'c\ud800', company: long }),
    ).toEqual({ title: 'T', company: 'x'.repeat(4095) })
  })

  it('names that are not Info fields are dropped, and a file with info stays minor 0', async () => {
    const notes = newNotes()
    const doc = await readGlad(
      packageOf(
        plain({ title: 'T', author: 'Ann', keywords: 'a, b', comments: 'C', license: 'MIT' }),
      ),
      notes,
    )
    expect(doc.info).toEqual({ title: 'T', license: 'MIT' })
    for (const field of ['author', 'keywords', 'comments'])
      expect(
        notes.resets!.some((r) => r.startsWith(`document.json: info.${field}:`)),
        field,
      ).toBe(true)
    expect(notes.newer).toBeUndefined()
    expect(json(await writeGlad(doc))).not.toHaveProperty('minor')
  })
})
