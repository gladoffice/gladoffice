// SPDX-License-Identifier: Apache-2.0
// docs/spec/ai.md, Checks for scripts and CI: `docs check` reports a body paragraph dressed up as a
// heading (fake_heading), and leaves alone the bold and large text that is not one.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '../../..')

const r = (text: string, rPr = '') =>
  `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`
const p = (runs: string, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${runs}</w:p>`
const body = (
  text = 'The quarter closed with steady revenue and lower costs across every region we serve.',
) => p(r(text))
const B = '<w:b/>'

/** a docx from the CLI's own Markdown conversion (real styles part), its body replaced */
async function docxWithBody(bodyXml: string): Promise<string> {
  const dir = tempDir()
  const md = join(dir, 'seed.md')
  writeFileSync(md, '# Seed\n\nSeed text.\n')
  const out = join(dir, 'doc.docx')
  expect((await run(['convert', md, '--to', 'docx', '--out', out])).code).toBe(0)
  const files = unzipSync(readFileSync(out))
  const xml = strFromU8(files['word/document.xml']!)
  const start = xml.indexOf('<w:body>') + '<w:body>'.length
  const sect = xml.lastIndexOf('<w:sectPr')
  files['word/document.xml'] = strToU8(xml.slice(0, start) + bodyXml + xml.slice(sect))
  writeFileSync(out, zipSync(files))
  return out
}

interface Issue {
  code: string
  level: string
  blockIndex?: number
  blockId?: string
  context?: string
  message: string
  suggest?: Record<string, unknown>
}

async function fakeHeadings(path: string): Promise<Issue[]> {
  const res = await run(['docs', 'check', path, '--json'])
  expect(res.code, res.stdout + res.stderr).toBe(0)
  return (res.json().detail.issues as Issue[]).filter((i) => i.code === 'fake_heading')
}

describe('docs check fake_heading', () => {
  it('fake_heading flags bold and enlarged body lines before body text', async () => {
    const path = await docxWithBody(
      p(r('Quarterly report', '<w:b/><w:sz w:val="40"/>')) +
        body() +
        p(r('Background', B)) +
        body() +
        p(r('Results and ', '<w:sz w:val="32"/>') + r('discussion', '<w:sz w:val="32"/>')) +
        body() +
        p(r('Next ', B) + r('steps', B)) +
        p(
          r('Ship the second release.'),
          '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>',
        ),
    )
    const found = await fakeHeadings(path)
    expect(found.map((i) => [i.blockIndex, i.context])).toEqual([
      [0, 'Quarterly report'],
      [2, 'Background'],
      [4, 'Results and discussion'],
      [6, 'Next steps'],
    ])
    expect(found.every((i) => i.level === 'info')).toBe(true)
    // the largest enlarged size is level 1, the next 2, bold-only lines below them
    expect(found.map((i) => i.suggest?.level)).toEqual([1, 3, 2, 3])
    expect(found[1]!.message).toContain('bold')
  })

  it('fake_heading leaves bold lead-ins, sentences, callouts, captions, list items and table cells alone', async () => {
    const cell = (inner: string) =>
      `<w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr>${inner}</w:tc>`
    const table =
      '<w:tbl><w:tblPr><w:tblW w:w="6000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>' +
      `<w:tr>${cell(p(r('Region', B)))}${cell(p(r('Revenue', B)))}</w:tr>` +
      `<w:tr>${cell(p(r('North')))}${cell(p(r('120')))}</w:tr></w:tbl>`
    const path = await docxWithBody(
      // a bold lead-in: the rest of the paragraph is plain
      p(
        r('Note:', B) +
          r(' the figures below are unaudited and may change before the annual report.'),
      ) +
        body() +
        // a whole bold sentence, a label leading into a list, a header row typed with tabs
        p(r('Always back up your data before you upgrade.', B)) +
        body() +
        p(r('Attendees:', B)) +
        p(r('Jane, Omar and Li'), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>') +
        p(r('Item', B) + '<w:r><w:rPr><w:b/></w:rPr><w:tab/></w:r>' + r('Amount', B)) +
        body() +
        // a shaded callout
        p(r('Important', B), '<w:shd w:val="clear" w:color="auto" w:fill="FFF2CC"/>') +
        body() +
        // a caption before a table
        p(r('Table 1 Revenue by region', B)) +
        table +
        body() +
        // a bold list item
        p(r('First step', B), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>') +
        body() +
        // a real heading
        p(r('Summary'), '<w:pStyle w:val="Heading2"/>') +
        body() +
        // two bold lines in a row: the first is not followed by body text
        p(r('Jane Doe', B)) +
        p(r('Chief Executive Officer of the company and chair of the board', B)) +
        // a bold number, and a bold line at the end
        p(r('2024', B)) +
        body() +
        p(r('Thank you', B)),
    )
    expect(await fakeHeadings(path)).toEqual([])
  })

  it("fake_heading's suggested op makes the line a heading", async () => {
    const path = await docxWithBody(p(r('Background', B)) + body() + p(r('Scope', B)) + body())
    // never saved: no ids yet, the op names the block by index
    const unsaved = await fakeHeadings(path)
    expect(unsaved[0]).not.toHaveProperty('blockId')
    expect(unsaved[0]!.suggest).toMatchObject({ target: { blockIndexes: [0] } })
    // a save gives the paragraphs their ids
    const spacing = join(tempDir(), 'spacing.json')
    writeFileSync(
      spacing,
      JSON.stringify([
        { op: 'setParagraphFormat', target: { blockIndexes: [1] }, spaceAfter: 120 },
      ]),
    )
    expect((await run(['docs', 'apply', path, '--ops', spacing])).code).toBe(0)
    const found = await fakeHeadings(path)
    expect(found).toHaveLength(2)
    const ops = join(tempDir(), 'ops.json')
    writeFileSync(ops, JSON.stringify(found.map((i) => i.suggest)))
    const applied = await run(['docs', 'apply', path, '--ops', ops, '--json'])
    expect(applied.code, applied.stdout).toBe(0)
    expect(await fakeHeadings(path)).toEqual([])
    const items = (await run(['docs', 'read', path, '--json'])).json().detail.items
    expect(
      items
        .filter((i: { type: string }) => i.type === 'heading')
        .map((i: { text: string }) => i.text),
    ).toEqual(['Background', 'Scope'])
    // the issue named the block by its id, which the target used
    expect(found[0]!.blockId).toMatch(/^[0-9A-F]{8}$/)
    expect(found[0]!.suggest).toMatchObject({
      op: 'setHeadingLevel',
      target: { id: found[0]!.blockId },
    })
  })

  it("fake_heading finds only the lines typed as headings in the repository's fixtures", async () => {
    const dir = join(REPO, 'fixtures/docs')
    const hits: string[] = []
    for (const name of readdirSync(dir).filter((f) => f.endsWith('.docx'))) {
      for (const i of await fakeHeadings(join(dir, name)))
        hits.push(`${name} #${i.blockIndex} ${i.context}`)
    }
    expect(hits).toEqual(EXPECTED_FIXTURE_HITS)
  }, 300_000)
})

/**
 * The fixtures' lines set as headings in a body style (read one by one, 2026-11-24): section
 * labels made bold, enlarged titles, and an official document's masthead and title. The other
 * bold and large text of the 32 fixtures (lead-ins, labels with a colon, tabbed header rows,
 * table cells, captions, real headings) is not reported.
 */
const EXPECTED_FIXTURE_HITS: string[] = [
  '15-hyperlinks-bookmarks.docx #14 Cross-references',
  '18-paragraph-formatting.docx #2 Alignment',
  '18-paragraph-formatting.docx #8 Indents',
  '18-paragraph-formatting.docx #13 Line spacing',
  '18-paragraph-formatting.docx #20 Space before and after',
  '18-paragraph-formatting.docx #26 Borders and shading',
  '18-paragraph-formatting.docx #29 Keep with next / keep lines together / widow control',
  '23-chinese-vertical.docx #5 春晓',
  '24-chinese-official-document.docx #0 北风市人民政府文件',
  '24-chinese-official-document.docx #3 北风市人民政府关于做好二〇二六年冬季安全生产工作的通知',
  '25-rtl-arabic-hebrew.docx #3 تقرير العمليات لعام 2026',
  '25-rtl-arabic-hebrew.docx #17 סקירת התפעול 2026',
]
