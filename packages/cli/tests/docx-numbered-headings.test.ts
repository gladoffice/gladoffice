// SPDX-License-Identifier: Apache-2.0
// Headings numbered through their styles, as `docs read`, `docs check` and `convert` tell of them
// (docs/spec/docs-shared-agent.md, Numbered headings; docs/spec/docs-export-lifecycle.md).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const LEVELS = [
  { format: 'decimal', text: '%1' },
  { format: 'decimal', text: '%1.%2' },
]

it('numbered headings are headings, with their numbers in the exports', async () => {
  const dir = tempDir()
  const file = (name: string) => join(dir, name)
  writeFileSync(file('in.md'), '# One\n\nText\n\n## Part\n\n# Two\n\n1. First\n2. Second\n')
  const doc = file('doc.docx')
  expect((await run(['convert', file('in.md'), '--to', 'docx', '--out', doc])).code).toBe(0)
  const ops = [
    { op: 'defineList', headings: true, levels: LEVELS },
    { op: 'insertToc', afterBlockIndex: -1 },
  ]
  writeFileSync(file('ops.json'), JSON.stringify(ops))
  const applied = await run(['docs', 'apply', doc, '--ops', file('ops.json'), '--json'])
  expect(applied.code, applied.stdout + applied.stderr).toBe(0)

  const read = await run(['docs', 'read', doc, '--json'])
  const blocks = read.json().detail.items as Array<{ type: string; level?: number; text: string }>
  expect(blocks.filter((b) => b.type === 'heading').map((b) => [b.level, b.text])).toEqual([
    [1, 'One'],
    [2, 'Part'],
    [1, 'Two'],
  ])
  expect(blocks.filter((b) => b.type === 'listitem')).toHaveLength(2)

  const check = await run(['docs', 'check', doc, '--json'])
  const codes = (check.json().detail.issues as Array<{ code: string }>).map((issue) => issue.code)
  expect(codes).not.toContain('toc_stale')
  expect(codes).not.toContain('fake_heading')

  for (const to of ['md', 'html'])
    expect((await run(['convert', doc, '--to', to, '--out', file(`out.${to}`)])).code).toBe(0)
  expect(readFileSync(file('out.md'), 'utf8')).toContain(
    '# 1 One\n\nText\n\n## 1.1 Part\n\n# 2 Two\n\n1. First\n2. Second\n',
  )
  const html = readFileSync(file('out.html'), 'utf8')
  for (const heading of [
    /<h1[^>]*>1 One<\/h1>/,
    /<h2[^>]*>1\.1 Part<\/h2>/,
    /<h1[^>]*>2 Two<\/h1>/,
  ])
    expect(html).toMatch(heading)
})

it('convert to HTML keeps a number a Word list jumps to', async () => {
  const dir = tempDir()
  const file = (name: string) => join(dir, name)
  writeFileSync(file('in.md'), 'Text\n')
  const doc = file('doc.docx')
  expect((await run(['convert', file('in.md'), '--to', 'docx', '--out', doc])).code).toBe(0)
  const html = '<ol><li>One</li><li>Two</li><li value="10">Ten</li><li>Eleven</li></ol>'
  writeFileSync(
    file('ops.json'),
    JSON.stringify([{ op: 'insertContent', html, afterBlockIndex: 0 }]),
  )
  expect((await run(['docs', 'apply', doc, '--ops', file('ops.json')])).code).toBe(0)
  expect((await run(['convert', doc, '--to', 'html', '--out', file('out.html')])).code).toBe(0)
  expect(readFileSync(file('out.html'), 'utf8')).toMatch(
    /<li>Two<\/li><li value="10">Ten<\/li><li>El/,
  )
})

it('convert keeps the numbers of Word lists right after another in Markdown', async () => {
  const dir = tempDir()
  const [md, doc, out] = ['in.md', 'doc.docx', 'out.md'].map((name) => join(dir, name)) as [
    string,
    string,
    string,
  ]
  const lists = '1. One\n2. Two\n   1. Inner\n\n   7) Jump\n\n5) Five\n6) Six\n\n1. Again\n'
  writeFileSync(md, lists)
  expect((await run(['convert', md, '--to', 'docx', '--out', doc])).code).toBe(0)
  expect((await run(['convert', doc, '--to', 'md', '--out', out])).code).toBe(0)
  expect(readFileSync(out, 'utf8')).toBe(lists)
})

it.each([
  ['- One\n\nPlain\n\n- Two\n'],
  ['1. One\n\nPlain\n\n1. Two\n'],
  ['1. One\n\nPlain\n\n2. Two\n'],
  ['- One\n  - Inner\n\nPlain\n\n- Two\n'],
])(
  'a plain paragraph between two list items stays between two lists in Word: %j',
  async (lists) => {
    const dir = tempDir()
    const [md, doc, out] = ['in.md', 'doc.docx', 'out.md'].map((name) => join(dir, name)) as [
      string,
      string,
      string,
    ]
    writeFileSync(md, lists)
    expect((await run(['convert', md, '--to', 'docx', '--out', doc])).code).toBe(0)
    expect((await run(['convert', doc, '--to', 'md', '--out', out])).code).toBe(0)
    expect(readFileSync(out, 'utf8')).toBe(lists)
  },
)

it('convert keeps the Chinese numbers of a Word list', async () => {
  const dir = tempDir()
  const file = (name: string) => join(dir, name)
  writeFileSync(file('in.md'), '1. 总则\n   1. 目的\n2. 附则\n\n完\n')
  const doc = file('doc.docx')
  expect((await run(['convert', file('in.md'), '--to', 'docx', '--out', doc])).code).toBe(0)
  const levels = [
    { format: 'chineseCounting', text: '%1、' },
    { format: 'decimal', text: '%2.' },
  ]
  writeFileSync(
    file('ops.json'),
    JSON.stringify([{ op: 'defineList', target: { blockIndexes: [0, 1, 2] }, levels }]),
  )
  const applied = await run(['docs', 'apply', doc, '--ops', file('ops.json')])
  expect(applied.code, applied.stdout + applied.stderr).toBe(0)
  for (const to of ['md', 'html'])
    expect((await run(['convert', doc, '--to', to, '--out', file(`out.${to}`)])).code).toBe(0)
  // Markdown numbers in Arabic figures alone: there they are text
  expect(readFileSync(file('out.md'), 'utf8')).toBe('一、总则\n\n1. 目的\n\n二、附则\n\n完\n')
  const html = readFileSync(file('out.html'), 'utf8')
  expect(html).toContain(`<li style="list-style-type: '一、 '">总则<ol><li>目的</li></ol></li>`)
  expect(html).toContain(`<li style="list-style-type: '二、 '">附则</li>`)
})

it('convert to HTML keeps first-line indents and emphasis marks; Markdown has no form for them', async () => {
  const dir = tempDir()
  const file = (name: string) => join(dir, name)
  writeFileSync(file('in.md'), '# 标题\n\n第一段\n\n第二段\n\n第三段\n')
  const doc = file('doc.docx')
  expect((await run(['convert', file('in.md'), '--to', 'docx', '--out', doc])).code).toBe(0)
  const parts = unzipSync(readFileSync(doc))
  const paragraph = (ind: string, run: string, text: string) =>
    `<w:p><w:pPr><w:ind ${ind}/></w:pPr><w:r><w:rPr>${run}</w:rPr><w:t>${text}</w:t></w:r></w:p>`
  const body =
    paragraph('w:firstLineChars="200" w:firstLine="420"', '<w:sz w:val="21"/>', '两格') +
    paragraph('w:firstLine="240"', '<w:em w:val="dot"/><w:sz w:val="24"/>', '着重') +
    paragraph('w:left="420" w:hanging="420"', '<w:em w:val="comma"/>', '悬挂')
  const xml = strFromU8(parts['word/document.xml']!).replace('<w:body>', `<w:body>${body}`)
  writeFileSync(doc, zipSync({ ...parts, 'word/document.xml': strToU8(xml) }))
  expect((await run(['convert', doc, '--to', 'html', '--out', file('out.html')])).code).toBe(0)
  const html = readFileSync(file('out.html'), 'utf8')
  expect(html).toContain('<p style="text-indent: 2em">两格</p>')
  expect(html).toContain(
    '<p style="text-indent: 1em"><span style="text-emphasis:filled dot;text-emphasis-position:under right">着重</span></p>',
  )
  expect(html).toContain(
    '<p><span style="text-emphasis:filled sesame;text-emphasis-position:over right">悬挂</span></p>',
  )
  const markdown = await run(['convert', doc, '--to', 'md', '--out', file('out.md'), '--json'])
  expect(markdown.json().warnings).toEqual([
    expect.objectContaining({
      code: 'formatting_dropped',
      message: expect.stringContaining('emphasis marks'),
    }),
  ])
  expect(readFileSync(file('out.md'), 'utf8')).toBe(
    '两格\n\n着重\n\n悬挂\n\n# 标题\n\n第一段\n\n第二段\n\n第三段\n',
  )
})

it('convert keeps a Word list start and continuation in Markdown and HTML', async () => {
  const dir = tempDir()
  const file = (name: string) => join(dir, name)
  writeFileSync(file('in.md'), '5. First\n6. Second\n\nBreak\n')
  const doc = file('doc.docx')
  expect((await run(['convert', file('in.md'), '--to', 'docx', '--out', doc])).code).toBe(0)
  writeFileSync(
    file('ops.json'),
    JSON.stringify([{ op: 'moveBlocks', blockIndexes: [2], afterBlockIndex: 0 }]),
  )
  expect((await run(['docs', 'apply', doc, '--ops', file('ops.json')])).code).toBe(0)
  for (const to of ['md', 'html'])
    expect((await run(['convert', doc, '--to', to, '--out', file(`out.${to}`)])).code).toBe(0)
  expect(readFileSync(file('out.md'), 'utf8')).toContain('5. First\n\nBreak\n\n6. Second')
  expect(readFileSync(file('out.html'), 'utf8')).toMatch(/<ol start="5">.*<ol start="6">/s)
})
