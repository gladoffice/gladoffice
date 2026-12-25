// SPDX-License-Identifier: Apache-2.0
// dropMacros and hasMacros (docs/spec/gladsheet.md, Macros): an .xlsx or .docx never holds a
// VBA project.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { documentAsTemplate, dropMacros, hasMacros, templateAsDocument } from '../src/index'

const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const VBA = 'http://schemas.microsoft.com/office/2006/relationships/vbaProject'
const types = (main: string, part: string, extra = '') =>
  `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/><Override PartName="/${part}" ContentType="${main}"/>${extra}</Types>`
const rels = (items: [string, string, string][]) =>
  `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${RELS}">${items
    .map(([id, type, target]) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`)
    .join('')}</Relationships>`

/** a macro-enabled workbook: a sheet, the VBA project and its signature */
const xlsm = (main = 'application/vnd.ms-excel.sheet.macroEnabled.main+xml') =>
  zipSync({
    '[Content_Types].xml': strToU8(
      types(
        main,
        'xl/workbook.xml',
        '<Override PartName="/xl/vbaProjectSignature.bin" ContentType="application/vnd.ms-office.vbaProjectSignature"/>',
      ),
    ),
    '_rels/.rels': strToU8(rels([['rId1', `${OFFICE}/officeDocument`, 'xl/workbook.xml']])),
    'xl/workbook.xml': strToU8('<workbook/>'),
    'xl/_rels/workbook.xml.rels': strToU8(
      rels([
        ['rId1', `${OFFICE}/worksheet`, 'worksheets/sheet1.xml'],
        ['rId2', VBA, 'vbaProject.bin'],
      ]),
    ),
    'xl/worksheets/sheet1.xml': strToU8('<worksheet/>'),
    'xl/vbaProject.bin': new Uint8Array([1, 2, 3]),
    'xl/_rels/vbaProject.bin.rels': strToU8(
      rels([
        [
          'rId1',
          'http://schemas.microsoft.com/office/2006/relationships/vbaProjectSignature',
          'vbaProjectSignature.bin',
        ],
      ]),
    ),
    'xl/vbaProjectSignature.bin': new Uint8Array([4]),
  })

const docm = (main = 'application/vnd.ms-word.document.macroEnabled.main+xml') =>
  zipSync({
    '[Content_Types].xml': strToU8(types(main, 'word/document.xml')),
    '_rels/.rels': strToU8(rels([['rId1', `${OFFICE}/officeDocument`, 'word/document.xml']])),
    'word/document.xml': strToU8('<w:document/>'),
    'word/_rels/document.xml.rels': strToU8(rels([['rId9', VBA, 'vbaProject.bin']])),
    'word/vbaProject.bin': new Uint8Array([1]),
  })

describe('dropMacros', () => {
  it('dropMacros removes the VBA project from an xlsm and a docm', async () => {
    expect(hasMacros(xlsm())).toBe(true)
    const book = unzipSync(await dropMacros(xlsm()))
    expect(Object.keys(book).sort()).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/_rels/workbook.xml.rels',
      'xl/workbook.xml',
      'xl/worksheets/sheet1.xml',
    ])
    const ct = strFromU8(book['[Content_Types].xml']!)
    expect(ct).toContain(
      'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"',
    )
    expect(ct).not.toMatch(/vbaProject|macroEnabled/)
    const wbRels = strFromU8(book['xl/_rels/workbook.xml.rels']!)
    expect(wbRels).toContain('worksheets/sheet1.xml')
    expect(wbRels).not.toContain('vbaProject')
    expect(hasMacros(zipSync(book))).toBe(false)

    const doc = unzipSync(await dropMacros(docm()))
    expect(doc['word/vbaProject.bin']).toBeUndefined()
    expect(strFromU8(doc['[Content_Types].xml']!)).toContain(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
    )
    expect(strFromU8(doc['word/_rels/document.xml.rels']!)).not.toContain('vbaProject')
  })

  it('dropMacros leaves a package without macros as it is', async () => {
    const plain = zipSync({
      '[Content_Types].xml': strToU8(
        types(
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
          'xl/workbook.xml',
        ),
      ),
      'xl/workbook.xml': strToU8('<workbook/>'),
    })
    expect(hasMacros(plain)).toBe(false)
    expect(await dropMacros(plain)).toBe(plain)
  })

  it('dropMacros with asDocument gives a template its document content type and leaves the default alone', async () => {
    for (const [bytes, family, document] of [
      [
        docm('application/vnd.ms-word.template.macroEnabledTemplate.main+xml'),
        'wordprocessingml',
        'document',
      ],
      [xlsm('application/vnd.ms-excel.template.macroEnabled.main+xml'), 'spreadsheetml', 'sheet'],
    ] as const) {
      const template = unzipSync(await dropMacros(bytes))
      expect(strFromU8(template['[Content_Types].xml']!)).toContain(`${family}.template.main+xml`)
      const converted = unzipSync(await dropMacros(bytes, { asDocument: true }))
      const ct = strFromU8(converted['[Content_Types].xml']!)
      expect(ct).toContain(`${family}.${document}.main+xml`)
      expect(ct).not.toMatch(/template|macroEnabled|vbaProject/)
    }
  })

  it('dropMacros with asDocument makes a dotx, xltx or potx the document Office makes from it', async () => {
    const OOXML = 'application/vnd.openxmlformats-officedocument'
    for (const [family, template, document, part] of [
      ['wordprocessingml', 'template', 'document', 'word/document.xml'],
      ['spreadsheetml', 'template', 'sheet', 'xl/workbook.xml'],
      ['presentationml', 'template', 'presentation', 'ppt/presentation.xml'],
    ] as const) {
      const bytes = zipSync({
        '[Content_Types].xml': strToU8(types(`${OOXML}.${family}.${template}.main+xml`, part)),
        [part]: strToU8('<x/>'),
      })
      // a plain template stays a template by default
      expect(await dropMacros(bytes)).toBe(bytes)
      const ct = strFromU8(
        unzipSync(await dropMacros(bytes, { asDocument: true }))['[Content_Types].xml']!,
      )
      expect(ct).toContain(`${OOXML}.${family}.${document}.main+xml`)
      expect(ct).not.toContain('template')
    }
  })

  it('dropMacros with asDocument makes a ppsx, ppsm or potm a pptx', async () => {
    const part = 'ppt/presentation.xml'
    for (const main of [
      'application/vnd.openxmlformats-officedocument.presentationml.slideshow.main+xml',
      'application/vnd.ms-powerpoint.slideshow.macroEnabled.main+xml',
      'application/vnd.ms-powerpoint.template.macroEnabled.main+xml',
    ]) {
      const bytes = zipSync({
        '[Content_Types].xml': strToU8(types(main, part)),
        [part]: strToU8('<x/>'),
      })
      const ct = strFromU8(
        unzipSync(await dropMacros(bytes, { asDocument: true }))['[Content_Types].xml']!,
      )
      expect(ct).toContain(
        'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml',
      )
      expect(ct).not.toMatch(/macroEnabled|slideshow|template/)
    }
  })

  it('dropMacros reads a prefixed ct:Override as an Override', async () => {
    const OOXML = 'application/vnd.openxmlformats-officedocument'
    const bytes = zipSync({
      '[Content_Types].xml': strToU8(
        `<?xml version="1.0" encoding="UTF-8"?><ct:Types xmlns:ct="http://schemas.openxmlformats.org/package/2006/content-types"><ct:Default Extension="xml" ContentType="application/xml"/><ct:Override PartName="/word/document.xml" ContentType="${OOXML}.wordprocessingml.template.main+xml"/></ct:Types>`,
      ),
      'word/document.xml': strToU8('<x/>'),
    })
    const ct = strFromU8(
      unzipSync(await dropMacros(bytes, { asDocument: true }))['[Content_Types].xml']!,
    )
    expect(ct).toContain(`${OOXML}.wordprocessingml.document.main+xml`)
  })

  it('templateAsDocument makes a dotm a docm, its VBA project kept', async () => {
    const converted = unzipSync(
      await templateAsDocument(
        docm('application/vnd.ms-word.template.macroEnabledTemplate.main+xml'),
      ),
    )
    expect(strFromU8(converted['[Content_Types].xml']!)).toContain(
      'application/vnd.ms-word.document.macroEnabled.main+xml',
    )
    expect(converted['word/vbaProject.bin']).toBeDefined()
    const plain = docm()
    expect(await templateAsDocument(plain)).toBe(plain)
  })

  it('documentAsTemplate gives a main part typed only by the Default for .xml its own type', async () => {
    // as the Open XML SDK writes a .docx
    const parts = unzipSync(docm())
    const OOXML = 'application/vnd.openxmlformats-officedocument'
    const document = `${OOXML}.wordprocessingml.document.main+xml`
    const contentTypes = `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="${document}"/>`
    const made = await documentAsTemplate(
      zipSync({ ...parts, '[Content_Types].xml': strToU8(`${contentTypes}</Types>`) }),
    )
    expect(strFromU8(unzipSync(made)['[Content_Types].xml']!)).toBe(
      `${contentTypes}<Override PartName="/word/document.xml" ContentType="${OOXML}.wordprocessingml.template.main+xml"/></Types>`,
    )
  })

  it('dropMacros gives a macro-enabled package without a VBA project its plain content type', async () => {
    // a .pptm saved by a tool that wrote no macros: the .pptx made of it is still a .pptx
    const pptm = zipSync({
      '[Content_Types].xml': strToU8(
        types(
          'application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml',
          'ppt/presentation.xml',
        ),
      ),
      '_rels/.rels': strToU8(rels([['rId1', `${OFFICE}/officeDocument`, 'ppt/presentation.xml']])),
      'ppt/presentation.xml': strToU8('<p:presentation/>'),
    })
    const ct = strFromU8(unzipSync(await dropMacros(pptm))['[Content_Types].xml']!)
    expect(ct).toContain(
      'ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"',
    )
    expect(ct).not.toMatch(/macroEnabled/)
  })
})

describe('has-macros', () => {
  // Sheets asks it when a workbook opens: the zip gate (the package limits, office-zip.ts)
  // loads with the repair and Info code instead, out of Sheets' first open
  it('reads the directory without the zip gate', () => {
    for (const file of ['has-macros.ts', 'zip.ts'])
      expect(readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')).not.toMatch(
        /from '@gladoffice\/zip-gate'|from '\.\/office-zip'/,
      )
  })
})
