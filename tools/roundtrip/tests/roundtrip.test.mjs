// SPDX-License-Identifier: Apache-2.0
// The round-trip harness (tools/roundtrip/README.md) on packages made here: the checks
// find what a bad save does, and one Word file and one refused file go through run.mjs
// and the real Docs open and save.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { zipSync } from 'fflate'
import { xmllintAvailable } from '../../corpus/corpus.mjs'
import {
  idProblems,
  packageCheck,
  pptxSlideParts,
  problemKind,
  structure,
  xlsxSheetPart,
} from '../checks.mjs'
import { sample } from '../run.mjs'
import { compareRuns, readRecords, summarize } from '../report.mjs'

const enc = new TextEncoder()
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'

function docxParts(body) {
  return {
    '[Content_Types].xml': enc.encode(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    ),
    '_rels/.rels': enc.encode(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    ),
    'word/_rels/document.xml.rels': enc.encode(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    ),
    'word/styles.xml': enc.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${W}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`,
    ),
    'word/document.xml': enc.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W} ${R}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`,
    ),
  }
}

const BODY =
  '<w:p><w:bookmarkStart w:id="0" w:name="intro"/><w:r><w:t>Hello world</w:t></w:r><w:bookmarkEnd w:id="0"/>' +
  '<w:ins w:id="1" w:author="A" w:date="2026-01-01T00:00:00Z"><w:r><w:t xml:space="preserve"> added</w:t></w:r></w:ins></w:p>' +
  '<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>' +
  '<w:tr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>Cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
  '<w:sdt><w:sdtPr><w:alias w:val="Field"/><w:id w:val="7"/></w:sdtPr><w:sdtContent><w:p><w:r><w:t>Control</w:t></w:r></w:p></w:sdtContent></w:sdt>'

const docxBytes = (body) => zipSync(docxParts(body))

test('an unedited save that rewrites or drops a part is reported', () => {
  const original = docxParts(BODY)
  assert.deepEqual(packageCheck('docx', original, { ...original }), [])
  const saved = { ...original, 'word/styles.xml': enc.encode(`<w:styles ${W}/>`) }
  delete saved['word/_rels/document.xml.rels']
  const problems = packageCheck('docx', original, saved)
  assert.ok(problems.includes('unedited save rewrote: word/styles.xml'))
  assert.ok(problems.includes('part lost: word/_rels/document.xml.rels'))
})

test('an edit that drops a content control, a bookmark end or reuses a revision id is reported', () => {
  const original = docxParts(BODY)
  const broken = BODY.replace('<w:bookmarkEnd w:id="0"/>', '')
    .replace(/<w:sdt>.*<\/w:sdt>/, '<w:p><w:r><w:t>Control</w:t></w:r></w:p>')
    .replace(
      '</w:p><w:tbl>',
      '<w:del w:id="1" w:author="A"><w:r><w:delText>x</w:delText></w:r></w:del></w:p><w:tbl>',
    )
  const saved = { ...original, 'word/document.xml': docxParts(broken)['word/document.xml'] }
  const problems = packageCheck('docx', original, saved, { edited: new Set(['word/document.xml']) })
  assert.ok(problems.includes('count changed: word/document.xml w:sdt 1 → 0'), problems.join('\n'))
  assert.ok(problems.includes('count changed: word/document.xml w:bookmarkEnd 1 → 0'))
  assert.ok(problems.some((p) => p.startsWith('ids: word/document.xml bookmark start without end')))
  assert.ok(problems.includes('ids: revision id used twice (0 → 1)'))
  // the edited part may change; an untouched part may not
  const restyled = { ...original, 'word/styles.xml': enc.encode(`<w:styles ${W}/>`) }
  assert.deepEqual(
    packageCheck('docx', original, restyled, { edited: new Set(['word/document.xml']) }),
    ['untouched part rewritten: word/styles.xml'],
  )
  assert.deepEqual(idProblems('docx', original), {})
  // a bookmark gone with both ends is named by its kind
  const unmarked = BODY.replace(/<w:bookmark(Start|End) [^>]*\/>/g, '')
  assert.ok(
    packageCheck(
      'docx',
      original,
      { ...original, 'word/document.xml': docxParts(unmarked)['word/document.xml'] },
      { edited: new Set(['word/document.xml']) },
    ).includes('bookmark lost: user (1)'),
  )
  assert.equal(structure('docx', original)['word/document.xml w:tc'], 1)
})

test('a part rewritten only to spell ve: as mc: is named apart', () => {
  const VE = 'xmlns:ve="http://schemas.openxmlformats.org/markup-compatibility/2006"'
  const part = (prefix) =>
    enc.encode(`<w:styles ${W} ${VE.replace('ve', prefix)} ${prefix}:Ignorable=""/>`)
  const original = { ...docxParts(BODY), 'word/styles.xml': part('ve') }
  assert.deepEqual(
    packageCheck(
      'docx',
      original,
      { ...original, 'word/styles.xml': part('mc') },
      {
        edited: new Set(['word/document.xml']),
      },
    ),
    ['namespace prefix renamed: word/styles.xml'],
  )
})

test('a malformed changed part is reported', { skip: !xmllintAvailable() }, () => {
  const original = docxParts(BODY)
  const saved = {
    ...original,
    'word/document.xml': enc.encode('<w:document><w:body></w:document>'),
  }
  const problems = packageCheck('docx', original, saved, { edited: new Set(['word/document.xml']) })
  assert.ok(problems.includes('malformed: word/document.xml'))
})

test('workbook and deck parts are found through their relationships', () => {
  const parts = {
    'xl/workbook.xml': enc.encode(
      // prefixed SpreadsheetML and relationship names, as some producers write them
      `<x:workbook xmlns:ns2="${R.slice(9, -1)}"><x:sheets><x:sheet name="A &amp; B" sheetId="1" ns2:id="rId2"/></x:sheets></x:workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': enc.encode(
      '<ns3:Relationships><ns3:Relationship Id="rId2" Type="x" Target="worksheets/data.xml"/></ns3:Relationships>',
    ),
    'ppt/presentation.xml': enc.encode(
      `<p:presentation ${R}><p:sldIdLst><p:sldId id="256" r:id="rId7"/><p:sldId id="257" r:id="rId3"/></p:sldIdLst></p:presentation>`,
    ),
    'ppt/_rels/presentation.xml.rels': enc.encode(
      '<Relationships><Relationship Id="rId3" Target="slides/slide1.xml"/><Relationship Id="rId7" Target="/ppt/slides/slide9.xml"/></Relationships>',
    ),
  }
  assert.equal(xlsxSheetPart(parts, 'A & B'), 'xl/worksheets/data.xml')
  assert.deepEqual(pptxSlideParts(parts), ['ppt/slides/slide9.xml', 'ppt/slides/slide1.xml'])
  assert.equal(structure('pptx', parts)['presentation sldId'], 2)
})

test('a sample is seeded and sorted; problem kinds group their messages', () => {
  const files = Array.from({ length: 50 }, (_, i) => `f${String(i).padStart(2, '0')}`)
  assert.deepEqual(sample(files, 5, 7), sample(files, 5, 7))
  assert.notDeepEqual(sample(files, 5, 7), sample(files, 5, 8))
  assert.deepEqual(sample(files, 5, 7), [...sample(files, 5, 7)].sort())
  assert.equal(problemKind('count changed: word/document.xml w:sdt 1 → 0'), 'count changed')
  assert.equal(problemKind('paragraphs 3 → 4'), 'paragraphs')
  assert.equal(problemKind('missing target: word/_rels/x.rels → y'), 'missing target')
  const s = summarize([
    { file: 'a', status: 'opened', unchanged: [], edits: { paragraph: [], cell: null } },
    { file: 'b', status: 'opened', unchanged: ['part lost: x'], edits: { paragraph: [] } },
    { file: 'c', status: 'refused', reason: 'not a zip' },
  ])
  assert.deepEqual(s.statuses, { opened: 2, refused: 1 })
  assert.equal(s.phases['edit cell'].notApplicable, 1)
  assert.equal(s.kinds[0].kind, 'part lost')
  assert.equal(s.examples[0].example, 'b')
  // a branch against its base: what each file gained and lost
  const diff = compareRuns(
    [{ file: 'b', status: 'opened', unchanged: ['part lost: x'], edits: {} }],
    [
      {
        file: 'b',
        status: 'opened',
        unchanged: ['ids: revision id used twice (0 → 1)'],
        edits: {},
      },
    ],
  )
  assert.deepEqual(
    [diff.files, diff.fixed[0].class, diff.added[0].class],
    [1, 'unedited | part lost: x', 'unedited | ids: revision id used twice (N → N)'],
  )
})

test(
  'a Word file round-trips through the Docs code and a broken file is refused',
  { timeout: 300_000 },
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'roundtrip-test-'))
    try {
      const good = join(dir, 'good.docx')
      const bad = join(dir, 'bad.docx')
      writeFileSync(good, docxBytes(BODY))
      writeFileSync(bad, 'not a zip')
      const list = join(dir, 'files.txt')
      writeFileSync(list, `${good}\n${bad}\n`)
      const out = join(dir, 'out')
      const r = spawnSync(
        process.execPath,
        [
          resolve(import.meta.dirname, '../run.mjs'),
          '--format',
          'docx',
          '--files',
          list,
          '--out',
          out,
          '--min-free-gb',
          '0',
          '--max-load',
          '1000',
        ],
        { encoding: 'utf8' },
      )
      assert.equal(r.status, 0, r.stderr + r.stdout)
      const records = Object.fromEntries(readRecords(out).map((rec) => [rec.file, rec]))
      assert.equal(records[bad].status, 'refused')
      const rec = records[good]
      assert.equal(rec.status, 'opened', JSON.stringify(rec))
      assert.deepEqual(rec.unchanged, [])
      assert.deepEqual(rec.edits, { paragraph: [], cell: [], control: [] })
      assert.match(readFileSync(join(out, 'summary.md'), 'utf8'), /\| opened \| 1 \|/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)
