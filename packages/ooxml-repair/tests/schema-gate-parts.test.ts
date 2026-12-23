// SPDX-License-Identifier: Apache-2.0
// The schema gate (tools/ooxml-validate) checks every spreadsheet and glossary part we write or carry.
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { validateOoxml, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'

const S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'

it.skipIf(!xmllintAvailable()).each([
  ['xl/worksheets/sheet1.xml', `<worksheet xmlns="${S}"><bogus/></worksheet>`],
  ['xl/tables/table1.xml', `<table xmlns="${S}"><bogus/></table>`],
  ['xl/comments1.xml', `<comments xmlns="${S}"><bogus/></comments>`],
  ['xl/comments/comment2.xml', `<comments xmlns="${S}"><bogus/></comments>`],
  [
    'xl/pivotTables/pivotTable1.xml',
    `<pivotTableDefinition xmlns="${S}"><bogus/></pivotTableDefinition>`,
  ],
  [
    'word/glossary/document.xml',
    `<w:glossaryDocument xmlns:w="${W}"><w:bogus/></w:glossaryDocument>`,
  ],
  ['word/glossary/styles.xml', `<w:styles xmlns:w="${W}"><w:bogus/></w:styles>`],
])('an element the schema does not know is a problem in %s', async (part, xml) => {
  const zip = new JSZip().file(part, xml)
  const problems = await validateOoxml(await zip.generateAsync({ type: 'uint8array' }))
  expect(problems.map((p) => p.part)).toContain(part)
})
