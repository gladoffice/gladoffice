// SPDX-License-Identifier: Apache-2.0
/**
 * Reference-manager citation fields (Zotero, EndNote, Mendeley, Citavi...) read straight
 * from WordprocessingML, for the tests that check a save keeps them (docs/spec/
 * docs-citation-fields.md). A field is described by its code: the begin, separate and end
 * characters with any w:fldData, the instruction text joined across its w:instrText runs
 * (exactly, white space included) and the nested fields inside the instruction (EndNote's
 * EN.CITE.DATA). Its result is the text Word shows. How the runs are split is not part of
 * either: Word and the plugins read the joined field code.
 */
import { strToU8, zipSync } from 'fflate'

/** The instruction of a plugin citation or bibliography field. */
export const CITATION_INSTR_RE =
  /^\s*ADDIN\s+(?:ZOTERO_|EN\.CITE|EN\.REFLIST|CSL_CITATION|Mendeley|CITAVI|PAPERS2_|RW\.|REFWORKS|NE\.Ref)/i

const TOKEN_RE =
  /<w:fldChar\b([^>]*?)(?:\/>|>([\s\S]*?)<\/w:fldChar>)|<w:instrText\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:instrText>)|<w:t\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:t>)|<w:tab\s*\/>|<w:(?:br|cr)\b[^>]*\/>|<\/w:p>|<mc:Fallback\b[\s\S]*?<\/mc:Fallback>|<w:del\b[^>]*[^/]>[\s\S]*?<\/w:del>/g

export function decodeXml(text) {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&')
}

/**
 * Every outermost complex field of a part whose instruction is a plugin citation, in
 * document order: `{ instr, code, result }`. `code` is the field code as a string of
 * tokens (`{` begin with its fldData, the instruction text, nested `{...}`, `|` separate,
 * `}` end); `result` is the visible text of the result, a new line between paragraphs.
 */
export function citationFields(xml) {
  const out = []
  let depth = 0
  let field = null
  for (const m of xml.matchAll(TOKEN_RE)) {
    const token = m[0]
    if (token.startsWith('<mc:Fallback') || token.startsWith('<w:del')) continue
    if (token.startsWith('<w:fldChar')) {
      const type = /w:fldCharType="([^"]+)"/.exec(m[1] ?? '')?.[1]
      const data = /<w:fldData\b[^>]*>([\s\S]*?)<\/w:fldData>/.exec(m[2] ?? '')?.[1]
      if (type === 'begin') {
        depth++
        if (depth === 1) field = { instr: '', code: '', result: '', separated: false }
        // base64: white space in it is not data
        if (field) field.code += data ? `{[${decodeXml(data).replace(/\s+/g, '')}]` : '{'
      } else if (type === 'separate') {
        if (field) {
          field.code += '|'
          if (depth === 1) field.separated = true
        }
      } else if (type === 'end') {
        if (field) field.code += '}'
        depth--
        if (depth === 0 && field) {
          if (CITATION_INSTR_RE.test(field.instr))
            out.push({ instr: field.instr, code: field.code, result: field.result })
          field = null
        }
        if (depth < 0) depth = 0
      }
      continue
    }
    if (!field) continue
    if (token.startsWith('<w:instrText')) {
      const text = decodeXml(m[3] ?? '')
      if (depth === 1 && !field.separated) field.instr += text
      field.code += text
      continue
    }
    if (!field.separated) continue
    if (token.startsWith('<w:t')) field.result += decodeXml(m[4] ?? '')
    else if (token.startsWith('<w:tab')) field.result += '\t'
    else field.result += '\n'
  }
  return out
}

/** A citation field's code with its instruction white space trimmed (for messages). */
export function citationKind(instr) {
  return /ADDIN\s+([^\s{]+)/.exec(instr)?.[1] ?? '?'
}

/** The parts of a package that can hold citations: body, notes, headers and footers. */
export function citationParts(entries) {
  return Object.keys(entries)
    .filter((name) => /^word\/(document|footnotes|endnotes|header\d*|footer\d*)\.xml$/.test(name))
    .sort()
}

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

const escapeText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const run = (inner) => `<w:r>${inner}</w:r>`
const fld = (type, inner = '') =>
  run(
    inner
      ? `<w:fldChar w:fldCharType="${type}">${inner}</w:fldChar>`
      : `<w:fldChar w:fldCharType="${type}"/>`,
  )
const instr = (text) => run(`<w:instrText xml:space="preserve">${escapeText(text)}</w:instrText>`)
const text = (t, rPr = '') => run(`${rPr}<w:t xml:space="preserve">${escapeText(t)}</w:t>`)
const base64 = (s) => Buffer.from(s, 'utf-8').toString('base64')

/** Zotero's citation JSON (CSL_CITATION), with characters XML must escape */
export const ZOTERO_CITATION = `ADDIN ZOTERO_ITEM CSL_CITATION {"citationID":"Kq3vT1aB","properties":{"formattedCitation":"(Doe, 2020)","plainCitation":"(Doe, 2020)","noteIndex":0},"citationItems":[{"id":17,"uris":["http://zotero.org/users/1/items/ABCD2345"],"itemData":{"id":17,"type":"article-journal","title":"Fields & <codes> in \\"Word\\"","author":[{"family":"Doe","given":"Jane"}],"issued":{"date-parts":[["2020"]]}}}],"schema":"https://github.com/citation-style-language/schema/raw/master/csl-citation.json"}`
export const ZOTERO_BIBLIOGRAPHY =
  'ADDIN ZOTERO_BIBL {"uncited":[],"omitted":[],"custom":[]} CSL_BIBLIOGRAPHY'
/** Mendeley's citation: CSL_CITATION with its own `mendeley` block, characters XML must escape */
export const MENDELEY_CITATION = `ADDIN CSL_CITATION {"citationItems":[{"id":"ITEM-1","itemData":{"author":[{"dropping-particle":"","family":"Roe","given":"Richard","non-dropping-particle":"","parse-names":false,"suffix":""}],"id":"ITEM-1","issued":{"date-parts":[["2019"]]},"title":"Fields & <codes> in Word","type":"article-journal"},"uris":["http://www.mendeley.com/documents/?uuid=5b1f6a1c-7d0e-4f3a-9a58-0c2d9b6e1f11"]}],"mendeley":{"formattedCitation":"(Roe, 2019)","plainTextFormattedCitation":"(Roe, 2019)","previouslyFormattedCitation":"(Roe, 2019)"},"properties":{"noteIndex":0},"schema":"https://github.com/citation-style-language/schema/raw/master/csl-citation.json"}`
export const MENDELEY_BIBLIOGRAPHY = 'ADDIN Mendeley Bibliography CSL_BIBLIOGRAPHY'
/** Citavi's placeholder: the reference record as base64 in the instruction */
export const CITAVI_CITATION = `ADDIN CitaviPlaceholder{${base64('{"Id":"c1a7e2f0-3b4d-4e6a-8f19-2d5b7c9a0e13","Entries":[{"Id":"9d3f1b6e-5a2c-4c78-b0e4-6f8a1d2c3b45","Reference":"Poe, 2018 & more","Page":"<12>"}],"Style":"apa"}')}}`
const ENDNOTE_RECORD =
  '<EndNote><Cite><Author>Doe</Author><Year>2020</Year><RecNum>1</RecNum><DisplayText>(Doe 2020)</DisplayText><record><rec-number>1</rec-number><titles><title>Fields &amp; codes</title></titles></record></Cite></EndNote>'
/** Zotero's document preferences, which it splits into 255-character ZOTERO_PREF_n properties */
const ZOTERO_PREFS =
  '<data data-version="3" zotero-version="6.0.30"><session id="Qm9vT2Zk"/><style id="http://www.zotero.org/styles/apa" locale="en-US" hasBibliography="1" bibliographyStyleHasBeenSet="1"/><prefs><pref name="fieldType" value="Field"/><pref name="automaticJournalAbbreviations" value="true"/></prefs></data>'

/**
 * A minimal Word package with the documented field forms of the plugins: a Zotero
 * citation and its two-paragraph bibliography, an EndNote citation (EN.CITE with its
 * EN.CITE.DATA payload in w:fldData, the result linking to the reference list) and its
 * two-paragraph EN.REFLIST, a Zotero citation whose code is split over 60 w:instrText
 * runs, and the ZOTERO_PREF_n document properties. Paragraph texts are in `CITATION_FIXTURE`.
 * With `allPlugins` the package also holds a Mendeley citation and bibliography and a Citavi
 * citation (and Mendeley's document properties); its paragraph texts are in
 * `CITATION_FIXTURE_ALL`.
 */
export function citationFixtureDocx({ allPlugins = false } = {}) {
  const split = []
  const chunk = Math.ceil(ZOTERO_CITATION.length / 60)
  for (let i = 0; i < ZOTERO_CITATION.length; i += chunk)
    split.push(ZOTERO_CITATION.slice(i, i + chunk))
  const p = (inner, pPr = '') => `<w:p>${pPr}${inner}</w:p>`
  const body = [
    p(text('Plain opening paragraph.')),
    p(
      text('Zotero says ') +
        fld('begin') +
        instr(` ${ZOTERO_CITATION} `) +
        fld('separate') +
        text('(Doe, 2020)') +
        fld('end') +
        text(' in the text.'),
    ),
    p(
      text('EndNote says ') +
        fld('begin', `<w:fldData xml:space="preserve">${base64(ENDNOTE_RECORD)}</w:fldData>`) +
        instr(' ADDIN EN.CITE ') +
        fld('begin', `<w:fldData xml:space="preserve">${base64(ENDNOTE_RECORD)}</w:fldData>`) +
        instr(' ADDIN EN.CITE.DATA ') +
        fld('end') +
        fld('separate') +
        text('(') +
        `<w:hyperlink w:anchor="_ENREF_1" w:tooltip="Doe, 2020 #1" w:history="1">${text('Doe 2020')}</w:hyperlink>` +
        text(')') +
        fld('end') +
        text(' too.'),
    ),
    p(
      text('Split code ') +
        fld('begin') +
        split.map(instr).join('') +
        fld('separate') +
        text('(Doe, ') +
        text('2020', '<w:rPr><w:i/></w:rPr>') +
        text(')') +
        fld('end') +
        text(' here.'),
    ),
    ...(allPlugins
      ? [
          p(
            text('Mendeley says ') +
              fld('begin') +
              instr(` ${MENDELEY_CITATION} `) +
              fld('separate') +
              text('(Roe, 2019)') +
              fld('end') +
              text(' here.'),
          ),
          p(
            text('Citavi says ') +
              fld('begin') +
              instr(` ${CITAVI_CITATION} `) +
              fld('separate') +
              text('(Poe, 2018)') +
              fld('end') +
              text(' too.'),
          ),
        ]
      : []),
    p(text('References')),
    p(
      fld('begin') +
        instr(` ${ZOTERO_BIBLIOGRAPHY} `) +
        fld('separate') +
        text('Doe, J. (2020). Fields & codes.'),
      '<w:pPr><w:pStyle w:val="Bibliography"/></w:pPr>',
    ),
    p(
      text('Roe, R. (2019). Second entry.') + fld('end'),
      '<w:pPr><w:pStyle w:val="Bibliography"/></w:pPr>',
    ),
    p(
      fld('begin') +
        instr(' ADDIN EN.REFLIST ') +
        fld('separate') +
        '<w:bookmarkStart w:id="1" w:name="_ENREF_1"/>' +
        text('Doe J. 2020. Fields and codes.') +
        '<w:bookmarkEnd w:id="1"/>',
    ),
    p(
      '<w:bookmarkStart w:id="2" w:name="_ENREF_2"/>' +
        text('Roe R. 2019. Second entry.') +
        '<w:bookmarkEnd w:id="2"/>' +
        fld('end'),
    ),
    ...(allPlugins
      ? [
          p(
            fld('begin') +
              instr(` ${MENDELEY_BIBLIOGRAPHY} `) +
              fld('separate') +
              text('Roe, R. (2019). Mendeley bibliography entry.') +
              fld('end'),
            '<w:pPr><w:pStyle w:val="Bibliography"/></w:pPr>',
          ),
        ]
      : []),
    p(text('Closing paragraph.')),
  ].join('')
  const prefs = []
  for (let i = 0; i < ZOTERO_PREFS.length; i += 255) prefs.push(ZOTERO_PREFS.slice(i, i + 255))
  const properties = prefs.map((value, i) => [`ZOTERO_PREF_${i + 1}`, value])
  // Mendeley keeps its document settings as custom properties too
  if (allPlugins)
    properties.push(
      ['Mendeley Document_1', 'True'],
      ['Mendeley Citation Style_1', 'http://www.zotero.org/styles/apa'],
    )
  const files = {
    '[Content_Types].xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/>' +
      '</Types>',
    '_rels/.rels':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/>' +
      '</Relationships>',
    'word/document.xml':
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}"><w:body>${body}` +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>',
    'docProps/custom.xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
      properties
        .map(
          ([name, value], i) =>
            `<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="${i + 2}" name="${name}"><vt:lpwstr>${escapeText(value)}</vt:lpwstr></property>`,
        )
        .join('') +
      '</Properties>',
  }
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])))
}

/** The visible paragraph texts of `citationFixtureDocx`, in order. */
export const CITATION_FIXTURE = [
  'Plain opening paragraph.',
  'Zotero says (Doe, 2020) in the text.',
  'EndNote says (Doe 2020) too.',
  'Split code (Doe, 2020) here.',
  'References',
  'Doe, J. (2020). Fields & codes.',
  'Roe, R. (2019). Second entry.',
  'Doe J. 2020. Fields and codes.',
  'Roe R. 2019. Second entry.',
  'Closing paragraph.',
]

/** The visible paragraph texts of `citationFixtureDocx({ allPlugins: true })`, in order. */
export const CITATION_FIXTURE_ALL = [
  ...CITATION_FIXTURE.slice(0, 4),
  'Mendeley says (Roe, 2019) here.',
  'Citavi says (Poe, 2018) too.',
  ...CITATION_FIXTURE.slice(4, 9),
  'Roe, R. (2019). Mendeley bibliography entry.',
  CITATION_FIXTURE[9],
]

/** The custom document properties a plugin keeps (Zotero's ZOTERO_PREF_n, Mendeley's...). */
export function pluginProperties(customXml) {
  const out = {}
  for (const m of customXml.matchAll(/<property\b([^>]*)>([\s\S]*?)<\/property>/g)) {
    const name = /\bname="([^"]*)"/.exec(m[1])?.[1] ?? ''
    if (/^(ZOTERO_|Mendeley|CITAVI|EN\.)/i.test(name)) out[name] = m[2]
  }
  return out
}
