// SPDX-License-Identifier: Apache-2.0
// Document properties › Info in a .glad file (docs/spec/document-info.md; docs/format/glad.md).
import { strFromU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import Ajv2020 from 'ajv/dist/2020'
import { readGlad, writeGlad } from './glad-package'
import { GLADOFFICE_MIME } from './formats'
import { gladSchema } from './glad-schema'
import { createDocument } from '../utils/factory'

const json = (bytes: Uint8Array) => JSON.parse(strFromU8(unzipSync(bytes)['document.json']!))
const packageOf = (document: unknown) =>
  zipSync({
    mimetype: [new TextEncoder().encode(GLADOFFICE_MIME), { level: 0 }],
    'document.json': new TextEncoder().encode(JSON.stringify(document)),
  })

describe('.glad Info', () => {
  it('a .glad with info is written as schema 5 and reads back', async () => {
    const doc = createDocument({ name: 'Info', width: 800, height: 600 })
    doc.info = { title: 'Spring menu', author: 'Ann Lee', subject: '' }
    const bytes = await writeGlad(doc)
    const document = json(bytes)
    expect(document.schema).toBe(5)
    // empty fields are not written
    expect(document.info).toEqual({ title: 'Spring menu', author: 'Ann Lee' })
    expect((await readGlad(bytes)).info).toEqual({ title: 'Spring menu', author: 'Ann Lee' })
    const validate = new Ajv2020({ strict: true, allowUnionTypes: true }).compile(gladSchema())
    expect(validate(document), JSON.stringify(validate.errors)).toBe(true)
  })

  it('a .glad without fonts or info is written as schema 4', async () => {
    const doc = createDocument({ name: 'Plain', width: 800, height: 600 })
    expect(json(await writeGlad(doc)).schema).toBe(4)
    doc.info = { title: '' }
    const document = json(await writeGlad(doc))
    expect(document.schema).toBe(4)
    expect(document.info).toBeUndefined()
  })

  it('a malformed info is dropped and schema 4 has none', async () => {
    const document = {
      schema: 5,
      name: 'I',
      width: 10,
      height: 10,
      pages: [{ id: 'p', elements: [] }],
      info: { title: 'T', author: 7, subject: '', other: 'x' },
    }
    expect((await readGlad(packageOf(document))).info).toEqual({ title: 'T' })
    expect((await readGlad(packageOf({ ...document, info: 'T' }))).info).toBeUndefined()
    await expect(readGlad(packageOf({ ...document, schema: 4 }))).rejects.toThrow(
      'Not a valid .glad design file: unknown field info',
    )
    const four = new Ajv2020({ strict: true, allowUnionTypes: true }).compile(
      gladSchema('https://x/4', 4),
    )
    expect(four({ ...document, schema: 4 })).toBe(false)
  })
})
