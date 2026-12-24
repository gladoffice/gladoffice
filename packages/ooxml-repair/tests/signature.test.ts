// SPDX-License-Identifier: Apache-2.0
// A digitally signed package (docs/spec/architecture.md, Office compatibility on save): a file
// written after an edit holds no part of the signature the edit ended.
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { repairPackage } from '../src/index'
import { hasSignature } from '../src/has-signature'

const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument'
const SIGNATURE = 'application/vnd.openxmlformats-package.digital-signature'
const MAIN = {
  docx: ['word/document.xml', 'wordprocessingml.document.main+xml', '<w:document/>'],
  xlsx: ['xl/workbook.xml', 'spreadsheetml.sheet.main+xml', '<workbook/>'],
  pptx: ['ppt/presentation.xml', 'presentationml.presentation.main+xml', '<p:presentation/>'],
} as const

/** a package signed as Office signs it: the origin typed by extension, the signature by name */
function office(kind: keyof typeof MAIN, signed: boolean): Uint8Array {
  const [path, type, xml] = MAIN[kind]
  const relationship = (id: string, name: string, target: string) =>
    `<Relationship Id="${id}" Type="${name}" Target="${target}"/>`
  const rels = (items: string) =>
    strToU8(`<Relationships xmlns="${PACKAGE}/relationships">${items}</Relationships>`)
  const origin = `${PACKAGE}/relationships/digital-signature`
  const when = (text: string) => (signed ? text : '')
  return zipSync({
    '[Content_Types].xml': strToU8(
      `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        when(`<Default Extension="sigs" ContentType="${SIGNATURE}-origin"/>`) +
        `<Override PartName="/${path}" ContentType="application/vnd.openxmlformats-officedocument.${type}"/>` +
        when(
          `<Override PartName="/_xmlsignatures/sig1.xml" ContentType="${SIGNATURE}-xmlsignature+xml"/>`,
        ) +
        '</Types>',
    ),
    '_rels/.rels': rels(
      relationship('rId1', OFFICE, path) +
        when(relationship('rId4', `${origin}/origin`, '_xmlsignatures/origin.sigs')),
    ),
    [path]: strToU8(xml),
    ...(signed && {
      '_xmlsignatures/origin.sigs': new Uint8Array(),
      '_xmlsignatures/_rels/origin.sigs.rels': rels(
        relationship('rId1', `${origin}/signature`, 'sig1.xml'),
      ),
      '_xmlsignatures/sig1.xml': strToU8('<Signature/>'),
    }),
  })
}

describe('a signed package', () => {
  it.each(['docx', 'xlsx', 'pptx'] as const)(
    'a saved %s keeps no part, relationship or content type of its signature',
    async (kind) => {
      const signed = office(kind, true)
      expect(hasSignature(signed)).toBe(true)
      const saved = await repairPackage(signed, kind)
      expect(hasSignature(saved)).toBe(false)
      const texts = (bytes: Uint8Array) =>
        Object.entries(unzipSync(bytes)).map(([name, part]) => [name, strFromU8(part)])
      expect(texts(saved)).toEqual(texts(office(kind, false)))
    },
  )

  it('an OpenDocument file is signed when it holds document signatures', () => {
    const odt = { mimetype: strToU8('application/vnd.oasis.opendocument.text') }
    expect(hasSignature(zipSync(odt))).toBe(false)
    const signed = { ...odt, 'META-INF/documentsignatures.xml': strToU8('<Signature/>') }
    expect(hasSignature(zipSync(signed))).toBe(true)
  })

  it('a package without a signature keeps its bytes, and only an Office package has one', async () => {
    const plain = office('docx', false)
    expect(await repairPackage(plain, 'docx')).toBe(plain)
    expect(hasSignature(plain)).toBe(false)
    expect(hasSignature(strToU8('_xmlsignatures/origin.sigs'))).toBe(false)
  })
})
