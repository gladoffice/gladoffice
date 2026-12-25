// SPDX-License-Identifier: Apache-2.0
// Heading numbering through `docs apply` (docs/spec/docs-shared-agent.md, Lists): defineList with
// headings: true links a multilevel list to the Heading 1-3 styles, as Word's "Link level to style".
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'

async function created(): Promise<string> {
  const dir = tempDir()
  const md = join(dir, 'in.md')
  writeFileSync(md, '# One\n\nText\n\n## One one\n\n### Deep\n\n# Two\n')
  const out = join(dir, 'doc.docx')
  const r = await run(['create', '--type', 'docx', '--from', md, '--out', out])
  expect(r.code, r.stderr).toBe(0)
  return out
}

async function apply(doc: string, ops: unknown[]) {
  const opsFile = join(tempDir(), 'ops.json')
  writeFileSync(opsFile, JSON.stringify(ops))
  return run(['docs', 'apply', doc, '--ops', opsFile, '--json'])
}

const LEVELS = [
  { format: 'decimal', text: '%1' },
  { format: 'decimal', text: '%1.%2' },
  { format: 'decimal', text: '%1.%2.%3' },
]

it('defineList headings numbers Heading 1-3 through a multilevel list linked to the styles', async () => {
  const doc = await created()
  const r = await apply(doc, [{ op: 'defineList', headings: true, levels: LEVELS }])
  expect(r.code, r.stdout + r.stderr).toBe(0)
  const zip = await JSZip.loadAsync(readFileSync(doc))
  const numbering = await zip.file('word/numbering.xml')!.async('string')
  const abs =
    /<w:abstractNum\b(?:(?!<\/w:abstractNum>)[\s\S])*?<w:pStyle w:val="Heading1"\/>[\s\S]*?<\/w:abstractNum>/.exec(
      numbering,
    )?.[0]
  expect(abs).toBeDefined()
  expect(abs).toContain('<w:pStyle w:val="Heading2"/>')
  expect(abs).toContain('<w:pStyle w:val="Heading3"/>')
  expect(abs).not.toContain('<w:pStyle w:val="Heading4"/>')
  expect(abs).toContain('<w:lvlText w:val="%1.%2.%3"/>')
  const absId = /w:abstractNumId="(\d+)"/.exec(abs!)![1]
  const numId = new RegExp(
    `<w:num w:numId="(\\d+)"[^>]*>\\s*<w:abstractNumId w:val="${absId}"/>`,
  ).exec(numbering)?.[1]
  expect(numId).toBeDefined()
  const styles = await zip.file('word/styles.xml')!.async('string')
  for (const [level, id] of ['Heading1', 'Heading2', 'Heading3'].entries()) {
    const style = new RegExp(`<w:style\\b[^>]*w:styleId="${id}"[\\s\\S]*?</w:style>`).exec(
      styles,
    )![0]
    expect(style).toMatch(
      new RegExp(`<w:numPr>(<w:ilvl w:val="${level}"/>)?<w:numId w:val="${numId}"/></w:numPr>`),
    )
    expect(style).toContain(`<w:outlineLvl w:val="${level}"/>`)
  }
})

/** the abstract lists linked to Heading 1, and the numbering part */
async function headingLists(doc: string): Promise<{ count: number; numbering: string }> {
  const zip = await JSZip.loadAsync(readFileSync(doc))
  const numbering = await zip.file('word/numbering.xml')!.async('string')
  const count = [...numbering.matchAll(/<w:abstractNum\b[\s\S]*?<\/w:abstractNum>/g)].filter((m) =>
    m[0].includes('<w:pStyle w:val="Heading1"/>'),
  ).length
  return { count, numbering }
}

it('defineList headings twice, in one batch or on a file already numbered, keeps one list', async () => {
  const doc = await created()
  const again = LEVELS.map((l, i) => (i === 0 ? { ...l, text: 'Part %1' } : l))
  const r = await apply(doc, [
    { op: 'defineList', headings: true, levels: LEVELS },
    { op: 'defineList', headings: true, levels: again },
  ])
  expect(r.code, r.stdout + r.stderr).toBe(0)
  expect((await headingLists(doc)).count).toBe(1)
  // the saved file now numbers its headings; numbering them again rewrites that list
  const third = LEVELS.map((l, i) => (i === 0 ? { ...l, text: 'Chapter %1' } : l))
  const r2 = await apply(doc, [{ op: 'defineList', headings: true, levels: third }])
  expect(r2.code, r2.stdout + r2.stderr).toBe(0)
  const { count, numbering } = await headingLists(doc)
  expect(count).toBe(1)
  expect(numbering).toContain('<w:lvlText w:val="Chapter %1"/>')
  expect(numbering).not.toContain('<w:lvlText w:val="Part %1"/>')
})

it('defineList headings rewrites every level of a heading list with more levels', async () => {
  const doc = await created()
  const six = Array.from({ length: 6 }, (_, i) => ({ format: 'decimal', text: `Old %${i + 1}` }))
  const r = await apply(doc, [{ op: 'defineList', headings: true, levels: six }])
  expect(r.code, r.stdout + r.stderr).toBe(0)
  const r2 = await apply(doc, [{ op: 'defineList', headings: true, levels: LEVELS }])
  expect(r2.code, r2.stdout + r2.stderr).toBe(0)
  const { count, numbering } = await headingLists(doc)
  expect(count).toBe(1)
  expect(numbering).not.toContain('Old')
  expect(numbering).toContain('<w:pStyle w:val="Heading6"/>')
})

it('defineList refuses headings with a target', async () => {
  const doc = await created()
  const r = await apply(doc, [
    { op: 'defineList', headings: true, target: { blockIndexes: [0] }, levels: LEVELS },
  ])
  expect(r.code).toBe(1)
  expect(r.json().detail.failures[0].message).toContain('headings')
})
