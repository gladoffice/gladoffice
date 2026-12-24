// SPDX-License-Identifier: Apache-2.0
// A .glad package named from its first entries (docs/spec/editors/design.md, The .glad file).
import { describe, expect, it } from 'vitest'
import { zipSync, strToU8 } from 'fflate'
import { sniffMagic } from '../src/magic'
import {
  gladPackageKind,
  isGladdocPackage,
  isGladimagePackage,
  isGladPackage,
  isGladsheetPackage,
} from '../src/zip-head'

const MIME = 'application/vnd.gladoffice.design+zip'
const stored = (text: string): [Uint8Array, { level: 0 }] => [strToU8(text), { level: 0 }]

describe('.glad sniffing', () => {
  it('sniffMagic names a .glad and reads its kind without unzipping', () => {
    const glad = zipSync({
      mimetype: stored(MIME),
      kind: stored('video'),
      'document.json': strToU8('{}'),
    })
    expect(sniffMagic(glad)).toEqual({ id: 'glad', label: 'GladOffice design', ext: 'glad' })
    expect(isGladPackage(glad)).toBe(true)
    expect(gladPackageKind(glad)).toBe('video')
    const kindless = zipSync({ mimetype: stored(MIME), 'document.json': strToU8('{}') })
    expect(gladPackageKind(kindless)).toBeUndefined()
  })

  it('an Office zip or a deflated mimetype is not a .glad', () => {
    const pptx = zipSync({
      '[Content_Types].xml': strToU8('<x/>'),
      'ppt/presentation.xml': strToU8('<p/>'),
    })
    expect(sniffMagic(pptx)?.id).toBe('pptx')
    expect(isGladPackage(pptx)).toBe(false)
    const deflated = zipSync({ mimetype: [strToU8(MIME), { level: 9 }] })
    expect(isGladPackage(deflated)).toBe(false)
    expect(isGladPackage(strToU8('{"schema":6}'))).toBe(false)
    // sizes in the local header: a mimetype behind a data descriptor is refused
    const described = zipSync({ mimetype: stored(MIME) })
    described[6] = described[6]! | 8
    expect(isGladPackage(described)).toBe(false)
    expect(gladPackageKind(new Uint8Array(3))).toBeUndefined()
  })
})

it('a misnamed .gladimage opens in Image by its mimetype (docs/spec/gladimage.md)', () => {
  const image = zipSync({ mimetype: stored('application/vnd.gladoffice.image+zip') })
  expect(sniffMagic(image)).toMatchObject({ id: 'gladimage', ext: 'gladimage' })
  expect(isGladimagePackage(image)).toBe(true)
  expect(isGladimagePackage(zipSync({ mimetype: stored(MIME) }))).toBe(false)
})

describe('.gladdoc sniffing (docs/spec/gladdoc.md)', () => {
  const DOC = 'application/vnd.gladoffice.document+zip'
  it('a misnamed .gladdoc opens in Docs by its mimetype', () => {
    const gladdoc = zipSync({ mimetype: stored(DOC), 'document.json': strToU8('{}') })
    expect(sniffMagic(gladdoc)).toEqual({
      id: 'gladdoc',
      label: 'GladOffice document',
      ext: 'gladdoc',
    })
    expect(isGladdocPackage(gladdoc)).toBe(true)
    expect(isGladPackage(gladdoc)).toBe(false)
    expect(isGladdocPackage(zipSync({ mimetype: stored(MIME) }))).toBe(false)
    expect(isGladdocPackage(zipSync({ mimetype: [strToU8(DOC), { level: 9 }] }))).toBe(false)
  })
})

describe('.gladsheet sniffing (docs/spec/gladsheet.md)', () => {
  const SHEET = 'application/vnd.gladoffice.spreadsheet+zip'
  it('a misnamed .gladsheet opens in Sheets by its mimetype', () => {
    const gladsheet = zipSync({ mimetype: stored(SHEET), 'workbook.json': strToU8('{}') })
    expect(sniffMagic(gladsheet)).toEqual({
      id: 'gladsheet',
      label: 'GladOffice spreadsheet',
      ext: 'gladsheet',
    })
    expect(isGladsheetPackage(gladsheet)).toBe(true)
    expect(isGladdocPackage(gladsheet)).toBe(false)
    expect(isGladsheetPackage(zipSync({ mimetype: stored(MIME) }))).toBe(false)
    expect(isGladsheetPackage(zipSync({ mimetype: [strToU8(SHEET), { level: 9 }] }))).toBe(false)
  })
})
