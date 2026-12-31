// SPDX-License-Identifier: Apache-2.0
// Inspect and remove hidden data (docs/spec/office-hidden-data.md, Acceptance).
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import {
  inspectHiddenData as inspectItems,
  itemText,
  removeHiddenData,
  type HiddenCategory,
  type Kind,
} from '../src/hidden-data/index'
import { short } from '../src/hidden-data/pkg'
import {
  newProblems,
  validateOoxml,
  xmllintAvailable,
} from '../../../tools/ooxml-validate/validate-pptx.mjs'
import {
  cleanDocx,
  hiddenDocx,
  hiddenPptx,
  hiddenXlsx,
  photoWithMetadata,
  plainPhoto,
} from './hidden-fixtures'

/** the findings with their items as the CLI prints them */
const inspectHiddenData = async (bytes: Uint8Array, kind: Kind) =>
  (await inspectItems(bytes, kind)).map((f) => ({ ...f, items: f.items.map(itemText) }))
const ids = async (bytes: Uint8Array, kind: Kind) =>
  (await inspectHiddenData(bytes, kind)).map((f) => f.category)
const parts = (bytes: Uint8Array) => unzipSync(bytes)
const text = (bytes: Uint8Array, name: string) => {
  const part = parts(bytes)[name]
  return part ? strFromU8(part) : undefined
}

const DOCX: HiddenCategory[] = [
  'properties',
  'personal-info',
  'comments',
  'revisions',
  'hidden-text',
  'custom-xml',
  'picture-metadata',
  'external-links',
]
const XLSX: HiddenCategory[] = [
  'properties',
  'comments',
  'hidden-sheets',
  'hidden-rows-columns',
  'custom-xml',
  'picture-metadata',
  'external-links',
]
const PPTX: HiddenCategory[] = [
  'properties',
  'comments',
  'hidden-slides',
  'notes',
  'custom-xml',
  'picture-metadata',
]
const FILES: [Kind, () => Uint8Array, (o: { macros: boolean }) => Uint8Array, HiddenCategory[]][] =
  [
    ['docx', () => hiddenDocx(), hiddenDocx, DOCX],
    ['xlsx', () => hiddenXlsx(), hiddenXlsx, XLSX],
    ['pptx', () => hiddenPptx(), hiddenPptx, PPTX],
  ]

describe('inspect', () => {
  it('inspect lists every category of a docx', async () => {
    expect(await ids(hiddenDocx(), 'docx')).toEqual(DOCX)
    expect(await ids(hiddenDocx({ macros: true }), 'docx')).toEqual([...DOCX, 'macros'])
    const found = await inspectHiddenData(hiddenDocx(), 'docx')
    const items = (id: HiddenCategory) => found.find((f) => f.category === id)!
    expect(items('properties').items).toEqual(
      expect.arrayContaining([
        'author: Jane Doe',
        'last modified by: John Roe',
        'title: Secret plan',
        'company: Acme Corp',
        'manager: Big Boss',
        'Client: Contoso',
      ]),
    )
    expect(items('comments').count).toBe(1)
    expect(items('revisions').count).toBe(4)
    expect(items('hidden-text')).toMatchObject({ count: 1, items: ['secret'] })
    expect(items('personal-info').items).toEqual(
      expect.arrayContaining(['variable: ClientName', 'template: Secret.dotm']),
    )
    expect(items('picture-metadata').items).toEqual([
      'word/media/photo.jpg: Exif, GPS, XMP, IPTC, comment',
    ])
    expect(items('external-links').items).toEqual([
      'file:///C:/Users/jane/Pictures/photo.jpg',
      'file:///C:/Users/jane/Templates/Secret.dotm',
    ])
  })

  it('inspect lists every category of an xlsx', async () => {
    expect(await ids(hiddenXlsx(), 'xlsx')).toEqual(XLSX)
    expect(await ids(hiddenXlsx({ macros: true }), 'xlsx')).toEqual([...XLSX, 'macros'])
    const found = await inspectHiddenData(hiddenXlsx(), 'xlsx')
    const get = (id: HiddenCategory) => found.find((f) => f.category === id)!
    expect(get('hidden-sheets')).toMatchObject({ count: 2, items: ['Hidden', 'Deep'] })
    expect(get('hidden-rows-columns')).toMatchObject({
      count: 2,
      items: ['Visible!D1', 'Visible!A3'],
    })
    expect(get('comments').count).toBe(2)
    expect(get('external-links').items).toEqual(['file:///C:/Users/jane/Budget.xlsx'])
  })

  it('inspect lists every category of a pptx', async () => {
    expect(await ids(hiddenPptx(), 'pptx')).toEqual(PPTX)
    expect(await ids(hiddenPptx({ macros: true }), 'pptx')).toEqual([...PPTX, 'macros'])
    const found = await inspectHiddenData(hiddenPptx(), 'pptx')
    const get = (id: HiddenCategory) => found.find((f) => f.category === id)!
    expect(get('hidden-slides')).toMatchObject({ count: 1, items: ['slide 2: Hidden secret'] })
    expect(get('notes').count).toBe(2)
    expect(get('comments').count).toBe(2)
  })

  it("an item's field and slide are data, said in the interface language", async () => {
    const docx = await inspectItems(hiddenDocx(), 'docx')
    const items = (id: HiddenCategory) => docx.find((f) => f.category === id)!.items
    expect(items('properties')).toEqual(
      expect.arrayContaining([
        { field: 'author', text: 'Jane Doe' },
        { field: 'last-modified-by', text: 'John Roe' },
        { text: 'Client: Contoso' },
      ]),
    )
    expect(items('personal-info')).toEqual(
      expect.arrayContaining([{ field: 'variable', text: 'ClientName' }]),
    )
    const pptx = await inspectItems(hiddenPptx(), 'pptx')
    expect(pptx.find((f) => f.category === 'hidden-slides')!.items).toEqual([
      { slide: 2, text: 'Hidden secret' },
    ])
    expect(itemText({ slide: 1, text: '', pictures: true })).toBe('slide 1: (picture)')
  })

  it('an item is cut at 60 characters as the CLI prints it, its label counted', () => {
    const [item] = short([{ field: 'last-modified-by', text: 'x'.repeat(80) }])
    expect(itemText(item!)).toBe(`last modified by: ${'x'.repeat(41)}…`)
    expect(itemText(item!)).toHaveLength(60)
  })

  it('a clean file has no categories', async () => {
    expect(await inspectHiddenData(cleanDocx(), 'docx')).toEqual([])
  })
})

describe('remove', () => {
  it.each(FILES)(
    'removing each category leaves the others (%s)',
    async (kind, make, withMacros, all) => {
      const source = withMacros({ macros: true })
      for (const category of [...all, 'macros' as const]) {
        const after = await ids(await removeHiddenData(source, kind, [category]), kind)
        expect(after, category).not.toContain(category)
        expect(after, category).toEqual([...all, 'macros'].filter((c) => c !== category))
      }
      expect(await ids(await removeHiddenData(make(), kind, all), kind)).toEqual([])
    },
  )

  it('tracked changes are accepted, not dropped', async () => {
    const out = await removeHiddenData(hiddenDocx(), 'docx', ['revisions'])
    const doc = text(out, 'word/document.xml')!
    expect(doc).toContain('<w:r><w:t>inserted</w:t></w:r>')
    expect(doc).not.toContain('deleted')
    expect(doc).not.toMatch(/<w:(ins|del|rPrChange)\b/)
    expect(doc).toContain('<w:b/>')
    expect(doc).toContain('<w:t xml:space="preserve">joined </w:t></w:r><w:r><w:t>next</w:t>')
    // the hidden run and the comment are other categories: they stay
    expect(doc).toContain('secret')
    expect(doc).toContain('<w:commentReference w:id="0"/>')
  })

  it('hidden sheets are deleted with their references', async () => {
    const out = await removeHiddenData(hiddenXlsx(), 'xlsx', ['hidden-sheets'])
    const book = text(out, 'xl/workbook.xml')!
    expect(book).toContain(
      '<sheets><sheet name="Visible" sheetId="1" r:id="rId1"/><sheet name="Last" sheetId="4" r:id="rId4"/></sheets>',
    )
    expect(book).toContain(
      '<definedName name="_xlnm.Print_Area" localSheetId="1">Last!$A$1:$B$2</definedName>',
    )
    expect(book).toContain('<definedName name="Secret">#REF!</definedName>')
    expect(book).not.toContain('localSheetId="3"')
    const names = Object.keys(parts(out))
    expect(names).not.toContain('xl/worksheets/sheet2.xml')
    expect(names).not.toContain('xl/worksheets/sheet3.xml')
    expect(names).not.toContain('xl/calcChain.xml')
    const sheet = text(out, 'xl/worksheets/sheet1.xml')!
    // no formula keeps a last value that a removed sheet gave it
    expect(sheet).toContain('<c r="B1"><f>#REF!*2</f></c>')
    expect(sheet).toContain('<c r="A2"><f>#REF!&amp;"x"</f></c>')
    expect(sheet).not.toContain('vhx')
    const strings = text(out, 'xl/sharedStrings.xml')!
    expect(strings).not.toContain('hidden sheet secret')
    expect(strings).toContain('<si><t>Hello</t></si><si><t>row secret</t></si>')
    expect(text(out, 'docProps/app.xml')).not.toContain('Deep')
    expect(text(out, '[Content_Types].xml')).not.toContain('sheet2.xml')
  })

  it('hidden rows and columns are emptied in place', async () => {
    const out = await removeHiddenData(hiddenXlsx(), 'xlsx', ['hidden-rows-columns'])
    const sheet = text(out, 'xl/worksheets/sheet1.xml')!
    expect(sheet).toContain('<c r="D1"/>')
    expect(sheet).toContain('<row r="3" hidden="1"><c r="A3"/></row>')
    expect(text(out, 'xl/sharedStrings.xml')).not.toContain('row secret')
  })

  it('external links are broken to their values', async () => {
    const out = await removeHiddenData(hiddenXlsx(), 'xlsx', ['external-links'])
    const sheet = text(out, 'xl/worksheets/sheet1.xml')!
    expect(sheet).toContain('<c r="C1"><v>7</v></c>')
    const book = text(out, 'xl/workbook.xml')!
    expect(book).not.toContain('externalReference')
    expect(book).not.toContain('Linked')
  })

  it('hidden slides are deleted with their notes and links', async () => {
    const out = await removeHiddenData(hiddenPptx(), 'pptx', ['hidden-slides'])
    const pres = text(out, 'ppt/presentation.xml')!
    expect(pres).toContain(
      '<p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="258" r:id="rId4"/></p:sldIdLst>',
    )
    expect(pres).toContain('<p:sldLst><p:sld r:id="rId4"/></p:sldLst>')
    expect(pres).toContain(
      '<p14:sldIdLst><p14:sldId id="256"/><p14:sldId id="258"/></p14:sldIdLst>',
    )
    const names = Object.keys(parts(out))
    for (const gone of [
      'ppt/slides/slide2.xml',
      'ppt/notesSlides/notesSlide2.xml',
      'ppt/media/secret.jpg',
    ])
      expect(names).not.toContain(gone)
    expect(names).toContain('ppt/notesSlides/notesSlide1.xml')
    expect(text(out, 'ppt/slides/slide1.xml')).not.toContain('hlinkClick')
    expect(text(out, 'ppt/slides/_rels/slide1.xml.rels')).not.toContain('slide2.xml')
    expect(text(out, 'docProps/app.xml')).not.toContain('Hidden secret')
  })

  it('picture metadata is cut without re-encoding', async () => {
    const out = await removeHiddenData(hiddenDocx(), 'docx', ['picture-metadata'])
    const photo = parts(out)['word/media/photo.jpg']!
    const plain = plainPhoto()
    const app0End = 4 + ((plain[4]! << 8) | plain[5]!)
    // the JFIF header, then a minimal Exif that keeps only the orientation (6)
    expect([...photo.subarray(0, app0End)]).toEqual([...plain.subarray(0, app0End)])
    const exif = photo.subarray(app0End, app0End + 36)
    expect([...exif.subarray(0, 4)]).toEqual([0xff, 0xe1, 0, 34])
    expect(strFromU8(exif.subarray(4, 10))).toBe('Exif\0\0')
    expect([...exif.subarray(20, 22)]).toEqual([0x01, 0x12])
    expect(exif[29]).toBe(6)
    // the picture's own data, byte for byte
    expect([...photo.subarray(app0End + 36)]).toEqual([...plain.subarray(app0End)])
    expect(photo.length).toBeLessThan(photoWithMetadata().length)
  })

  it('personal information is removed from a docx', async () => {
    const out = await removeHiddenData(hiddenDocx(), 'docx', ['personal-info'])
    const settings = text(out, 'word/settings.xml')!
    expect(settings).not.toContain('docVars')
    expect(settings).not.toContain('attachedTemplate')
    expect(settings).toMatch(/<w:settings [^>]*><w:removePersonalInformation\/>/)
    expect(text(out, 'word/comments.xml')).toContain('w:author="Author"')
    expect(text(out, 'word/document.xml')).not.toContain('Jane Doe')
    expect(text(out, 'word/_rels/settings.xml.rels') ?? '').not.toContain('Secret.dotm')
  })

  it('untouched parts keep their bytes', async () => {
    const source = hiddenDocx()
    const out = await removeHiddenData(source, 'docx', ['comments'])
    const before = parts(source)
    const after = parts(out)
    for (const name of [
      'word/settings.xml',
      'word/media/photo.jpg',
      'docProps/core.xml',
      'customXml/item1.xml',
    ])
      expect([...after[name]!], name).toEqual([...before[name]!])
    // entries keep their order
    const order = Object.keys(before).filter((n) => n in after)
    expect(Object.keys(after)).toEqual(order)
    expect(Object.keys(after)).not.toContain('word/comments.xml')
    expect(text(out, 'word/document.xml')).not.toMatch(/comment(RangeStart|RangeEnd|Reference)/)
  })

  it('nothing chosen returns the same bytes', async () => {
    const source = hiddenXlsx()
    expect(await removeHiddenData(source, 'xlsx', [])).toBe(source)
    expect(await removeHiddenData(source, 'xlsx', ['revisions'])).toBe(source)
    const clean = cleanDocx()
    expect(await removeHiddenData(clean, 'docx', ['properties', 'comments'])).toBe(clean)
  })

  it.skipIf(!xmllintAvailable()).each(FILES)(
    'the result passes the Office schema check (%s)',
    async (kind, make, _macros, all) => {
      const source = make()
      const before = await validateOoxml(source)
      const after = await validateOoxml(await removeHiddenData(source, kind, all))
      expect(newProblems(before, after)).toEqual([])
    },
    60000,
  )
})

it('inspection reports an unreadable workbook as an error', async () => {
  await expect(inspectHiddenData(Uint8Array.of(1, 2, 3), 'docx')).rejects.toThrow(/zip/i)
  const bytes = hiddenXlsx()
  // The workbook still contains its hidden sheets, but its final directory is incomplete.
  await expect(inspectHiddenData(bytes.subarray(0, -12), 'xlsx')).rejects.toThrow(/zip/i)
})

it('hidden data in parts stored in other capitals is found and removed', async () => {
  const stored = zipSync(
    Object.fromEntries(
      Object.entries(parts(hiddenDocx())).map(([name, data]) => [
        name.replace('comments.xml', 'COMMENTS.XML').replace('core.xml', 'Core.xml'),
        data,
      ]),
    ),
  )
  expect(await ids(stored, 'docx')).toEqual(await ids(hiddenDocx(), 'docx'))
  const cleaned = await removeHiddenData(stored, 'docx', ['comments', 'properties'])
  expect(Object.keys(parts(cleaned)).join()).not.toMatch(/comments/i)
  expect(await ids(cleaned, 'docx')).not.toContain('properties')
  expect(await removeHiddenData(stored, 'docx', ['macros'])).toBe(stored)
})

it('two relationships that spell one part differently both keep it', async () => {
  const at = 'word/_rels/document.xml.rels'
  const files = parts(hiddenDocx())
  const settings = 'word/_rels/settings.xml.rels'
  files['word/_rels/people.xml.rels'] = files[at]!
  files[at] = strToU8(strFromU8(files[at]!).replace('media/photo.jpg', 'media/PHOTO.JPG'))
  delete files[settings]
  const cleaned = await removeHiddenData(zipSync(files), 'docx', ['personal-info'])
  expect(parts(cleaned)['word/people.xml']).toBeUndefined()
  expect(parts(cleaned)['word/media/photo.jpg']).toBeDefined()
})

it('a comments part named in a relationships part in UTF-16 is found in any letter case', async () => {
  const at = 'word/_rels/document.xml.rels'
  const files = parts(hiddenDocx())
  files['word/COMMENTS.XML'] = files['word/comments.xml']!
  delete files['word/comments.xml']
  files[at] = new Uint8Array(Buffer.from('\ufeff' + strFromU8(files[at]!), 'utf16le'))
  const cleaned = await removeHiddenData(zipSync(files), 'docx', ['comments'])
  expect(Object.keys(parts(cleaned)).join()).not.toMatch(/comments/i)
})

it('a workbook whose own parts and relationships are in other capitals loses what is hidden', async () => {
  const files = Object.fromEntries(
    Object.entries(parts(hiddenXlsx())).map(([name, data]) => {
      const text = /\.(rels|xml)$/.test(name) ? strFromU8(data) : undefined
      const other = (s: string) =>
        s.replace(/workbook\.xml/g, 'Workbook.xml').replace(/sharedStrings/g, 'SharedStrings')
      const type = 'relationships/SharedStrings'
      return [
        other(name),
        text === undefined
          ? data
          : strToU8(other(text).replaceAll(type, 'relationships/sharedStrings')),
      ]
    }),
  )
  const stored = zipSync(files)
  expect(await ids(stored, 'xlsx')).toEqual(await ids(hiddenXlsx(), 'xlsx'))
  const all = await ids(stored, 'xlsx')
  const cleaned = await removeHiddenData(stored, 'xlsx', all)
  expect(await ids(cleaned, 'xlsx')).toEqual([])
})
