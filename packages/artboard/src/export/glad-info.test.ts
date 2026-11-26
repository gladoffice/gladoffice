// SPDX-License-Identifier: Apache-2.0
// Document properties › Info in a .glad file (docs/spec/document-info.md; docs/format/glad.md).
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import Ajv2020 from 'ajv/dist/2020'
import { readGlad, writeGlad } from './glad-package'
import { gladSchema } from './glad-schema'
import { createDocument } from '../utils/factory'
import { packageOf } from '../../tests/glad-package-of'

const json = (bytes: Uint8Array) => JSON.parse(strFromU8(unzipSync(bytes)['document.json']!))
describe('.glad Info', () => {
  it('a .glad with info writes it and reads it back', async () => {
    const doc = createDocument({ name: 'Info', width: 800, height: 600 })
    doc.info = { title: 'Spring menu', author: 'Ann Lee', subject: '' }
    const bytes = await writeGlad(doc)
    const document = json(bytes)
    expect(document.schema).toBe(6)
    // empty fields are not written
    expect(document.info).toEqual({ title: 'Spring menu', author: 'Ann Lee' })
    expect((await readGlad(bytes)).info).toEqual({ title: 'Spring menu', author: 'Ann Lee' })
    const validate = new Ajv2020({ strict: true, allowUnionTypes: true }).compile(gladSchema())
    expect(validate(document), JSON.stringify(validate.errors)).toBe(true)
  })

  it('a .glad with an empty info writes none', async () => {
    const doc = createDocument({ name: 'Plain', width: 800, height: 600 })
    doc.info = { title: '' }
    const document = json(await writeGlad(doc))
    expect(document.schema).toBe(6)
    expect(document.info).toBeUndefined()
  })

  it('a malformed info is dropped', async () => {
    const document = {
      schema: 6,
      name: 'I',
      width: 10,
      height: 10,
      pages: [{ id: 'p', elements: [] }],
      info: { title: 'T', author: 7, subject: '', other: 'x' },
    }
    expect((await readGlad(packageOf(document))).info).toEqual({ title: 'T' })
    expect((await readGlad(packageOf({ ...document, info: 'T' }))).info).toBeUndefined()
  })
})
