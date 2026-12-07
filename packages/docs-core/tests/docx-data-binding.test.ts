// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { parseDocx as parseEngine, saveDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../docx-engine/tests/helpers/build-docx'
import { refreshDataBindings } from '../src/docx-data-binding'

const parseDocx = (bytes: Uint8Array) => parseEngine(bytes, { documentPass: refreshDataBindings })

const STORE_ID = '{11111111-2222-3333-4444-555555555555}'
const CORE_ID = '{6C3C8BC8-F283-45AE-878A-BAB7291924A1}'

const customParts = (itemXml: string) => [
  { path: 'customXml/item1.xml', xml: itemXml, contentType: 'application/xml' },
  {
    path: 'customXml/itemProps1.xml',
    xml:
      `<ds:datastoreItem ds:itemID="${STORE_ID.toLowerCase()}" ` +
      'xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml"/>',
    contentType: 'application/vnd.openxmlformats-officedocument.customXmlProperties+xml',
  },
]

const bound = (xpath: string, content: string, store = STORE_ID, type = '<w:text/>') =>
  `<w:sdt><w:sdtPr><w:showingPlcHdr/>` +
  `<w:dataBinding w:prefixMappings="xmlns:ns0='urn:x'" w:xpath="${xpath}" w:storeItemID="${store}"/>` +
  `${type}</w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`

const para = (text: string) =>
  `<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>${text}</w:t></w:r><w:r><w:t>more</w:t></w:r></w:p>`

const textOf = (doc: Awaited<ReturnType<typeof parseDocx>>) =>
  doc.blocks
    .filter((b) => b.runs)
    .map((b) => b.runs!.map((r) => r.text).join(''))
    .join('|')

describe('data-bound content controls', () => {
  it('a plain-text control shows the value of its bound custom XML node', async () => {
    const bytes = await buildDocx({
      bodyXml: bound('/ns0:root[1]/ns0:title[1]', para('cached')),
      extraParts: customParts(
        '<ns0:root xmlns:ns0="urn:x"><ns0:title>Fish &amp; chips</ns0:title></ns0:root>',
      ),
    })
    const doc = await parseDocx(bytes)
    expect(textOf(doc)).toBe('Fish & chips')
    expect(doc.blocks[0].runs?.[0].bold).toBe(true)
  })

  it('a control bound to the core properties shows the document title', async () => {
    const bytes = await buildDocx({
      bodyXml: `<w:p><w:r><w:t xml:space="preserve">Title: </w:t></w:r>${bound(
        '/ns1:coreProperties[1]/ns0:title[1]',
        '<w:r><w:t>Click here</w:t></w:r>',
        CORE_ID,
      )}</w:p>`,
      extraParts: [
        {
          path: 'docProps/core.xml',
          xml:
            '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
            'xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Annual report</dc:title></cp:coreProperties>',
          contentType: 'application/vnd.openxmlformats-package.core-properties+xml',
        },
      ],
    })
    expect(textOf(await parseDocx(bytes))).toBe('Title: Annual report')
  })

  it('a bound control keeps its cached text for a date, a field, an empty node or an unread path', async () => {
    const store = customParts('<ns0:root xmlns:ns0="urn:x"><ns0:a>value</ns0:a><ns0:e/></ns0:root>')
    const field =
      '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r>' +
      '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>c2</w:t></w:r>' +
      '<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>'
    const bodyXml =
      bound('/ns0:root[1]/ns0:a[1]', para('c1'), STORE_ID, '<w:date/>') +
      bound('/ns0:root[1]/ns0:a[1]', field) +
      bound('/ns0:root[1]/ns0:e[1]', para('c3')) +
      bound("/ns0:root[1]/ns0:a[@id='x']", para('c4')) +
      bound('/ns0:root[1]/ns0:a[1]', para('c5'), '{00000000-0000-0000-0000-000000000000}')
    const doc = await parseDocx(await buildDocx({ bodyXml, extraParts: store }))
    expect(textOf(doc)).toBe('c1more|c2|c3more|c4more|c5more')
  })

  it('a bound control keeps its cached text for a drop-down, a format change, a comment range, an mc branch or CDATA', async () => {
    const a = '/ns0:root[1]/ns0:a[1]'
    const mc =
      '<w:p><mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
      '<mc:Choice Requires="w14"><w:r><w:t>c4</w:t></w:r></mc:Choice>' +
      '<mc:Fallback><w:r><w:t>c4</w:t></w:r></mc:Fallback></mc:AlternateContent></w:p>'
    const item = '<w:listItem w:displayText="Shown" w:value="value"/>'
    const bodyXml =
      bound(a, para('c1'), STORE_ID, `<w:dropDownList>${item}</w:dropDownList>`) +
      bound(a, para('c6'), STORE_ID, `<w:comboBox>${item}</w:comboBox>`) +
      bound(
        a,
        '<w:p><w:r><w:rPr><w:b/><w:rPrChange w:id="1"><w:rPr/></w:rPrChange></w:rPr><w:t>c2</w:t></w:r></w:p>',
      ) +
      bound(
        a,
        '<w:p><w:r><w:t xml:space="preserve">c3 </w:t></w:r><w:commentRangeStart w:id="0"/><w:r><w:t>x</w:t></w:r><w:commentRangeEnd w:id="0"/></w:p>',
      ) +
      bound(a, mc)
    const doc = await parseDocx(
      await buildDocx({
        bodyXml,
        extraParts: customParts('<ns0:root xmlns:ns0="urn:x"><ns0:a>value</ns0:a></ns0:root>'),
      }),
    )
    // the editor reads no mc branch inside a control, so the fourth shows nothing
    expect(textOf(doc)).toBe('c1more|c6more|c2|c3 x|')
    expect(doc.internal.documentXml).not.toContain('>value<')
    expect(doc.internal.documentXml.match(/>c4</g)).toHaveLength(2)
    const cdata = await parseDocx(
      await buildDocx({
        bodyXml: bound(a, para('c5')),
        extraParts: customParts(
          '<ns0:root xmlns:ns0="urn:x"><ns0:a>Fish <![CDATA[& chips]]></ns0:a></ns0:root>',
        ),
      }),
    )
    expect(textOf(cdata)).toBe('c5more')
  })

  it('only a multi-line control breaks the bound value into lines, as Word does', async () => {
    const a = '/ns0:root[1]/ns0:a[1]'
    const b = '/ns0:root[1]/ns0:b[1]'
    const multi = "<w:text w:multiLine='1'/>"
    const c = '/ns0:root[1]/ns0:c[1]'
    const bodyXml =
      bound(a, para('c1')) +
      bound(a, para('c2'), STORE_ID, multi) +
      bound(b, para('c3')) +
      bound(b, para('c4'), STORE_ID, multi) +
      bound(c, para('c5'), STORE_ID, multi)
    const doc = await parseDocx(
      await buildDocx({
        bodyXml,
        extraParts: customParts(
          '<ns0:root xmlns:ns0="urn:x"><ns0:a>one\ntwo</ns0:a><ns0:b>one&#13;two</ns0:b>' +
            '<ns0:c>one&#13;&#10;two</ns0:c></ns0:root>',
        ),
      }),
    )
    expect(textOf(doc)).toBe('onetwo|one\ntwo|onetwo|one\ntwo|one\ntwo')
  })

  it('a save keeps the binding and writes the bound value, as Word does', async () => {
    const bytes = await buildDocx({
      bodyXml: bound('/ns0:root[1]/ns0:title[1]', para('cached')) + '<w:p/>',
      extraParts: customParts(
        '<ns0:root xmlns:ns0="urn:x"><ns0:title>Bound</ns0:title></ns0:root>',
      ),
    })
    const doc = await parseDocx(bytes)
    const saved = await saveDocx(doc, [
      { kind: 'original', docxIndex: doc.blocks[0].docxIndex! },
      { kind: 'generated', block: { type: 'paragraph', runs: [{ text: 'edited' }] } },
    ])
    const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    expect(xml).toContain('<w:dataBinding')
    expect(xml).toContain('>Bound</w:t>')
    expect(xml).not.toContain('cached')
    expect(xml).not.toContain('<w:showingPlcHdr/>')
  })
})
