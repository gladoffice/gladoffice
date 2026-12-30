// SPDX-License-Identifier: Apache-2.0
// Every field written once (docs/spec/docs-source-roundtrip.md): each field Word knows, without a
// result and with one, in every place text can stand, its paragraph edited and saved five times.
import type { Run } from '@gladoffice/docx-engine'
import { readFields } from '@gladoffice/docs-core/editor/convert/field-check'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { editAndSave, run, saved } from './helpers/checked-save'

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

const CODES = [
  '=1+1',
  '=SUM(ABOVE)',
  'ADDIN x',
  'ADDIN EN.CITE x',
  'ADDIN ZOTERO_ITEM CSL_CITATION {}',
  'ADDRESSBLOCK \\f "a"',
  'ADVANCE \\r 3',
  'ASK a "b"',
  'AUTHOR',
  'AUTONUM',
  'AUTONUMLGL',
  'AUTONUMOUT',
  'AUTOTEXT x',
  'AUTOTEXTLIST "x"',
  'BARCODE "x" \\u',
  'BIBLIOGRAPHY',
  'BIDIOUTLINE',
  'CITATION a',
  'COMMENTS',
  'COMPARE a = b',
  'CONTROL Forms.x',
  'CREATEDATE',
  'DATABASE \\d "x"',
  'DATE',
  'DDE a b',
  'DDEAUTO a b',
  'DISPLAYBARCODE "a" QR',
  'DOCPROPERTY Title',
  'DOCVARIABLE v',
  'EDITTIME',
  'EMBED x',
  'FILENAME',
  'FILESIZE',
  'FILLIN "x"',
  'FORMCHECKBOX',
  'FORMDROPDOWN',
  'FORMTEXT',
  'GLOSSARY x',
  'GOTOBUTTON a b',
  'GREETINGLINE \\f "x"',
  'HYPERLINK "http://a.b/"',
  'HYPERLINK "http://a.b/" \\t "_blank"',
  'HYPERLINK \\l "x"',
  'IF a = b "c" "d"',
  'INCLUDEPICTURE "a.png"',
  'INCLUDETEXT "a.docx"',
  'INDEX',
  'INFO Title',
  'KEYWORDS',
  'LASTSAVEDBY',
  'LINK a "b"',
  'LISTNUM',
  'MACROBUTTON a b',
  'MERGEBARCODE a QR',
  'MERGEFIELD a',
  'MERGEREC',
  'MERGESEQ',
  'NEXT',
  'NEXTIF a = b',
  'NOTEREF a',
  'NUMCHARS',
  'NUMPAGES',
  'NUMWORDS',
  'PAGE',
  'PAGEREF a',
  'PRINT 27',
  'PRINTDATE',
  'PRIVATE',
  'QUOTE "a"',
  'RD "a.docx"',
  'REF a',
  'REVNUM',
  'SAVEDATE',
  'SECTION',
  'SECTIONPAGES',
  'SEQ Fig',
  'SET a "b"',
  'SHAPE x',
  'SKIPIF a = b',
  'STYLEREF "Heading 1"',
  'SUBJECT',
  'SYMBOL 65',
  'TA \\l "a"',
  'TC "a"',
  'TEMPLATE',
  'TIME',
  'TITLE',
  'TOA',
  'TOC \\o',
  'USERADDRESS',
  'USERINITIALS',
  'USERNAME',
  'XE "a"',
]

const FF_DATA: Record<string, string> = {
  FORMCHECKBOX: '<w:checkBox><w:sizeAuto/><w:default w:val="0"/></w:checkBox>',
  FORMDROPDOWN: '<w:ddList><w:listEntry w:val="RES"/><w:listEntry w:val="b"/></w:ddList>',
  FORMTEXT: '<w:textInput/>',
}
const mark = (type: string, inner = '') =>
  `<w:r><w:fldChar w:fldCharType="${type}"${inner ? `>${inner}</w:fldChar>` : '/>'}</w:r>`
const field = (code: string, result: string | null) => {
  const form = FF_DATA[code]
  return (
    mark('begin', form && `<w:ffData><w:name w:val="F"/><w:enabled/>${form}</w:ffData>`) +
    `<w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r>` +
    (result === null ? '' : mark('separate') + result) +
    mark('end')
  )
}
const line = (code: string, result: string | null) =>
  `<w:p>${run('Lead ')}${field(code, result)}${run(' tail')}</w:p>`
const cell = (inner: string) =>
  `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>${inner}</w:tc></w:tr></w:tbl><w:p/>`
const box = (inner: string) =>
  '<w:p><w:r><w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml" id="s" type="#_x0000_t202" style="width:200pt;height:900pt">' +
  `<v:textbox><w:txbxContent>${inner}</w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>`
const notes = (inner: string) => ({
  bodyXml: `<w:p>${run('Text')}<w:r><w:footnoteReference w:id="1"/></w:r></w:p>`,
  extraRels: `<Relationship Id="rId40" Target="footnotes.xml" Type="${REL}/footnotes"/>`,
  extraParts: [
    {
      path: 'word/footnotes.xml',
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml',
      xml: `<w:footnotes xmlns:w="${W}"><w:footnote w:id="1">${inner}</w:footnote></w:footnotes>`,
    },
  ],
})

type Docx = Parameters<typeof buildDocx>[0]
type Act = Parameters<typeof editAndSave>[1]
/** a letter before the first text of each paragraph */
const typed = <P extends { runs: Run[] }>(paras: readonly P[]): P[] =>
  paras.map((p) => ({
    ...p,
    runs: p.runs.map((r, i) => (i === 0 ? { ...r, text: `Z${r.text}` } : r)),
  }))
const typeInText: Act = (editor) => {
  const at: number[] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text!.includes('Lead')) at.push(pos)
  })
  const { tr } = editor.state
  for (const pos of at.reverse()) tr.insertText('Z', pos)
  editor.view.dispatch(tr)
}
const PLACES: [name: string, part: string, docx: (inner: string) => Docx, act: Act][] = [
  ['body', 'word/document.xml', (inner) => ({ bodyXml: inner }), typeInText],
  ['cell', 'word/document.xml', (inner) => ({ bodyXml: cell(inner) }), typeInText],
  [
    'text box',
    'word/document.xml',
    (inner) => ({ bodyXml: box(inner) }),
    (editor) => {
      const { tr } = editor.state
      editor.state.doc.descendants((node, pos) => {
        if (!node.attrs.textboxes) return
        const textboxes = node.attrs.textboxes.map((b: { paras: { runs: Run[] }[] }) => ({
          ...b,
          paras: typed(b.paras),
        }))
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, textboxes })
      })
      editor.view.dispatch(tr)
    },
  ],
  [
    'header',
    'word/header1.xml',
    (inner) => ({ bodyXml: `<w:p>${run('Text')}</w:p>`, headerXml: inner }),
    (_, { headerParas }) => ({ header: { text: '', paras: typed(headerParas!) } }),
  ],
  [
    'note',
    'word/footnotes.xml',
    notes,
    (_, { footnotes }) => ({
      footnotes: footnotes.map((n) => ({
        ...n,
        text: n.text.replace(/^/gm, 'Z'),
        richParas: typed(n.richParas!.map((runs) => ({ runs }))).map((p) => p.runs),
      })),
    }),
  ],
]
/** the codes of a part's fields, those left open, and how many paragraphs took every edit or none */
const read = (bytes: Uint8Array, part: string) => {
  const xml = strFromU8(unzipSync(bytes)[part]!)
  const times = (what: string) => xml.split(what).length - 1
  return {
    codes: readFields(xml)
      .fields.map((f) => f.code)
      .sort(),
    open: times('"begin"') - times('"end"'),
    edited: times('>ZZZZZLead'),
    whole: times('>ZZZZZLead') + times('>Lead'),
  }
}

describe('five edits and saves write every field once', () => {
  for (const [place, part, docx, act] of PLACES)
    it.each([
      ['without a separate', null],
      ['without a result', ''],
      ['with a result', run('RES')],
    ])(`in a ${place}, %s`, { timeout: 120_000 }, async (_name, result) => {
      // a header shows most fields as their text: such an edit is refused. One code at a time
      // shows which, and which paragraphs of the body are locked
      const alone = place === 'header' || place === 'body'
      let edited = 0
      for (const codes of alone ? CODES.map((code) => [code]) : [CODES]) {
        let bytes = await buildDocx(docx(codes.map((code) => line(code, result)).join('')))
        const before = read(bytes, part).codes
        for (let round = 0; round < 5; round++) {
          const outcome = await editAndSave(bytes, act)
          if (place === 'header' && outcome.refused !== undefined) break
          bytes = saved(outcome).bytes
          if (round < 4) continue
          const after = read(bytes, part)
          expect(after).toMatchObject({ codes: before, open: 0, whole: codes.length })
          edited += after.edited
        }
      }
      // the body locks the paragraph of a field it does not model
      const least: Record<string, number> = { body: 24, header: 6 }
      expect(edited).toBeGreaterThanOrEqual(least[place] ?? CODES.length)
    })

  // the body and a header lock such a paragraph
  it.each(PLACES.filter(([place]) => !/^(?:body|header)$/.test(place)))(
    'a code that runs on into the next paragraph, in a %s',
    async (_place, part, docx, act) => {
      const [first, last] = field('IF 1 = 1 "aCUTb" ""', run('RES')).split('CUT') as [
        string,
        string,
      ]
      const code = '<w:r><w:instrText xml:space="preserve">'
      const inner = `<w:p>${run('Lead ')}${first}</w:instrText></w:r></w:p><w:p>${code}${last}</w:p>`
      let bytes = await buildDocx(docx(inner))
      const before = read(bytes, part).codes
      for (let round = 0; round < 5; round++) bytes = saved(await editAndSave(bytes, act)).bytes
      expect(read(bytes, part)).toMatchObject({ codes: before, open: 0, edited: 1 })
    },
  )
})
