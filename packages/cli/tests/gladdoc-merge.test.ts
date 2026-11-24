// SPDX-License-Identifier: Apache-2.0
// docs/spec/gladdoc.md, Acceptance: .gladdoc in git with the real editor save path. Two
// branches each make one edit with the Docs engine (docs apply), the saves are stored as
// .gladdoc folders (ids carried from the base), and plain `git merge` (no driver) joins them.
// Every clean merge must decode to a docx that reopens with both edits.
import { spawnSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterAll, describe, expect, it } from 'vitest'
import { docxToGladdoc, gladdocToDocx, type GladdocFiles } from '@gladoffice/gladdoc'
import {
  applyDocOps,
  closeDocument,
  describeDocument,
  openDocument,
  saveDocument,
} from '../src/formats/docx'

const hasGit = spawnSync('git', ['--version']).status === 0
const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../fixtures/docs/${name}.docx`, import.meta.url)))
const work = mkdtempSync(join(tmpdir(), 'gladdoc-merge-'))
afterAll(() => rmSync(work, { recursive: true, force: true }))

// two one-pixel pictures (red and blue PNG)
const RED =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'
const BLUE =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC'
writeFileSync(join(work, 'red.png'), Buffer.from(RED, 'base64'))
writeFileSync(join(work, 'blue.png'), Buffer.from(BLUE, 'base64'))

async function edit(docx: Uint8Array, ops: Record<string, unknown>[]): Promise<Uint8Array> {
  const doc = await openDocument(docx)
  const outcome = await applyDocOps(
    doc,
    ops as never,
    { baseDir: work, ctx: { cwd: work, env: process.env } } as never,
  )
  expect(outcome.failures).toEqual([])
  const out = await saveDocument(doc)
  closeDocument(doc)
  return out
}

interface Seen {
  texts: string
  comments: string[]
  footnotes: string[]
  styles: string[]
  pictures: number
  rows: number[]
  lists: { text: string; numId: string; kind: string }[]
}
async function inspect(docx: Uint8Array): Promise<Seen> {
  const doc = await openDocument(docx)
  const blocks = describeDocument(doc, undefined, 100000) as {
    text?: string
    type?: string
    table?: { rows: number }
  }[]
  const json = doc.editor.getJSON() as {
    content: { type: string; attrs?: Record<string, unknown>; content?: { text?: string }[] }[]
  }
  const p = doc.parsed as unknown as {
    comments: { text: string }[]
    footnotes: { text: string }[]
    styles: Map<string, unknown>
  }
  const s = JSON.stringify(json)
  const seen: Seen = {
    texts: blocks.map((b) => b.text ?? '').join('\n'),
    comments: p.comments.map((c) => String(c.text)),
    footnotes: p.footnotes.map((n) => String(n.text)),
    styles: [...p.styles.keys()],
    pictures: s.split('docInlineImage').length - 1 + s.split('"blockType":"image"').length - 1,
    rows: blocks.filter((b) => b.type === 'table').map((b) => b.table?.rows ?? 0),
    lists: json.content
      .filter((b) => b.type === 'docListItem')
      .map((b) => ({
        text: (b.content ?? []).map((c) => c.text ?? '').join(''),
        numId: String(b.attrs?.numId),
        kind: String(b.attrs?.kind),
      })),
  }
  closeDocument(doc)
  return seen
}

/** a new list the way Word adds one: the next free abstractNumId and numId, one paragraph */
function addList(docx: Uint8Array, fmt: string, text: string, atStart: boolean): Uint8Array {
  const e = unzipSync(docx)
  let num = strFromU8(e['word/numbering.xml']!)
  let doc = strFromU8(e['word/document.xml']!)
  const next = (re: RegExp) => Math.max(...[...num.matchAll(re)].map((m) => Number(m[1]))) + 1
  const a = next(/w:abstractNumId="(\d+)"/g)
  const n = next(/<w:num w:numId="(\d+)"/g)
  const abs = `<w:abstractNum w:abstractNumId="${a}"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${fmt === 'bullet' ? '•' : '%1.'}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>`
  num = num
    .replace('<w:num ', abs + '<w:num ')
    .replace(
      '</w:numbering>',
      `<w:num w:numId="${n}"><w:abstractNumId w:val="${a}"/></w:num></w:numbering>`,
    )
  const p = `<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${n}"/></w:numPr></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`
  doc = atStart
    ? doc.replace(/<w:body>/, '<w:body>' + p)
    : doc.replace(/<w:sectPr(?![\s\S]*<w:sectPr)/, p + '<w:sectPr')
  return zipSync({ ...e, 'word/numbering.xml': strToU8(num), 'word/document.xml': strToU8(doc) })
}

const need =
  (...words: string[]) =>
  (s: Seen) =>
    words.filter((w) => !s.texts.includes(w)).map((w) => `lost: ${w}`)
const find = (find: string, replace: string, block: number) => ({
  op: 'findReplace',
  find,
  replace,
  target: { blockIndexes: [block] },
})

interface Scenario {
  id: string
  base?: string
  a: (d: Uint8Array) => Promise<Uint8Array> | Uint8Array
  b: (d: Uint8Array) => Promise<Uint8Array> | Uint8Array
  check: (s: Seen) => string[]
  /** must merge cleanly (the proof of concept's plain-git result); otherwise may or must conflict */
  expect: 'clean' | 'may-conflict' | 'conflict'
}
const ops =
  (...o: Record<string, unknown>[]) =>
  (d: Uint8Array) =>
    edit(d, o)
const SCENARIOS: Scenario[] = [
  {
    id: 's1',
    a: ops(find('Teams at Leeds', 'Crews at Leeds', 66)),
    b: ops(find('Headcount ended', 'Headcount finished', 69)),
    check: need('Crews at Leeds', 'Headcount finished'),
    expect: 'clean',
  },
  {
    id: 's2',
    a: ops(find('shorter changeovers', 'faster changeovers', 66)),
    b: ops(find('before the next is released', 'before the next stage is released', 66)),
    check: need('faster changeovers', 'next stage is released'),
    expect: 'clean',
  },
  {
    id: 's2b',
    a: ops(find('shorter changeovers', 'faster changeovers', 66)),
    b: ops(find('forty-five a year ago', 'fifty a year ago', 66)),
    check: need('faster changeovers', 'fifty a year ago'),
    expect: 'may-conflict',
  },
  {
    id: 's4',
    a: ops({
      op: 'insertContent',
      html: '<p>Alpha paragraph added by A.</p>',
      afterBlockIndex: 70,
    }),
    b: ops({
      op: 'insertContent',
      html: '<p>Bravo paragraph added by B.</p>',
      afterBlockIndex: 78,
    }),
    check: need('Alpha paragraph added by A.', 'Bravo paragraph added by B.'),
    expect: 'clean',
  },
  {
    id: 's5',
    a: ops({
      op: 'insertContent',
      html: '<p>Alpha paragraph added by A.</p>',
      afterBlockIndex: 70,
    }),
    b: ops({
      op: 'insertContent',
      html: '<p>Bravo paragraph added by B.</p>',
      afterBlockIndex: 70,
    }),
    check: need('Alpha paragraph added by A.', 'Bravo paragraph added by B.'),
    expect: 'may-conflict',
  },
  {
    id: 's6',
    a: ops({ op: 'insertImage', url: 'red.png', afterBlockIndex: 70 }),
    b: ops({ op: 'insertImage', url: 'blue.png', afterBlockIndex: 78 }),
    check: (s) => (s.pictures >= 2 ? [] : [`pictures: ${s.pictures}`]),
    expect: 'clean',
  },
  {
    id: 's7',
    a: ops({
      op: 'addComment',
      blockIndex: 72,
      comment: 'A asks: is this still true?',
      author: 'Ada',
    }),
    b: ops({
      op: 'addComment',
      blockIndex: 75,
      comment: 'B asks: please cite the source.',
      author: 'Ben',
    }),
    check: (s) =>
      ['A asks', 'B asks']
        .filter((w) => !s.comments.some((c) => c.includes(w)))
        .map((w) => `lost comment ${w}`),
    expect: 'clean',
  },
  {
    id: 's8',
    a: ops({ op: 'setList', target: { blockIndexes: [72] }, kind: 'number' }),
    b: ops({ op: 'setList', target: { blockIndexes: [75] }, kind: 'number' }),
    check: (s) => (s.lists.length >= 2 ? [] : ['list items lost']),
    expect: 'clean',
  },
  {
    id: 's9',
    a: ops({
      op: 'defineStyle',
      styleId: 'NoteA',
      name: 'Note A',
      type: 'paragraph',
      run: { italic: true },
    }),
    b: ops({
      op: 'defineStyle',
      styleId: 'ZetaB',
      name: 'Zeta B',
      type: 'paragraph',
      run: { bold: true },
    }),
    check: (s) =>
      ['NoteA', 'ZetaB'].filter((x) => !s.styles.includes(x)).map((x) => `lost style ${x}`),
    expect: 'clean',
  },
  {
    id: 's10',
    a: ops(find('Output (kt)', 'Output (kilotonnes)', 80)),
    b: ops(find('Energy (MWh/t)', 'Energy (MWh per tonne)', 80)),
    check: need('Output (kilotonnes)', 'Energy (MWh per tonne)'),
    expect: 'clean',
  },
  {
    id: 's11',
    a: ops({ op: 'insertTableRow', target: { blockIndexes: [80] }, row: 1, position: 'after' }),
    b: ops({ op: 'insertTableRow', target: { blockIndexes: [80] }, row: 3, position: 'after' }),
    check: (s) => (s.rows[0]! >= 7 ? [] : [`rows ${s.rows[0]}`]),
    expect: 'clean',
  },
  {
    id: 's13',
    a: ops({ op: 'insertFootnote', blockIndex: 72, text: 'Footnote by A: see the annex.' }),
    b: ops({ op: 'insertFootnote', blockIndex: 75, text: 'Footnote by B: source is the audit.' }),
    check: (s) => {
      const a = s.footnotes.findIndex((n) => n.includes('Footnote by A'))
      const b = s.footnotes.findIndex((n) => n.includes('Footnote by B'))
      return a < 0 || b < 0 ? ['lost a footnote'] : a === b ? ['both footnotes in one note'] : []
    },
    expect: 'clean',
  },
  {
    id: 's14',
    base: '02-lists',
    a: (d) => addList(d, 'bullet', 'A list item', false),
    b: (d) => addList(d, 'decimal', 'B list item', true),
    check: (s) => {
      const a = s.lists.find((x) => x.text === 'A list item')
      const b = s.lists.find((x) => x.text === 'B list item')
      return !a || !b
        ? ['list items lost']
        : a.numId === b.numId
          ? ['both lists share one number id']
          : []
    },
    expect: 'clean',
  },
  {
    id: 's3',
    a: ops(find('Teams at Leeds', 'Crews at Leeds', 66)),
    b: ops(find('Teams at Leeds', 'Staff at Leeds', 66)),
    check: () => [],
    expect: 'conflict',
  },
  {
    id: 's12',
    a: ops({ op: 'deleteBlocks', target: { blockIndexes: [66] } }),
    b: ops(find('Teams at Leeds', 'Crews at Leeds', 66)),
    check: () => [],
    expect: 'conflict',
  },
]

const git = (cwd: string, args: string[]) =>
  spawnSync(
    'git',
    [
      '-c',
      'core.autocrlf=false',
      '-c',
      'user.name=test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd, encoding: 'utf8' },
  )
function writeTree(dir: string, files: GladdocFiles) {
  for (const t of git(dir, ['ls-files', '-z']).stdout.split('\0').filter(Boolean))
    rmSync(join(dir, t), { force: true })
  for (const [n, v] of files) {
    mkdirSync(dirname(join(dir, n)), { recursive: true })
    writeFileSync(join(dir, n), v)
  }
}
function readTree(dir: string): GladdocFiles {
  const walk = (d: string): string[] =>
    readdirSync(d)
      .filter((f) => f !== '.git')
      .flatMap((f) =>
        statSync(join(d, f)).isDirectory()
          ? walk(join(d, f))
          : [relative(dir, join(d, f)).split('\\').join('/')],
      )
  return new Map(walk(dir).map((f) => [f, new Uint8Array(readFileSync(join(dir, f)))]))
}

async function run(s: Scenario): Promise<{ merge: 'clean' | 'conflict'; problems: string[] }> {
  const base = fixture(s.base ?? '27-long-document')
  const [a, b] = await Promise.all([s.a(base), s.b(base)])
  const dir = join(work, s.id)
  mkdirSync(dir)
  git(dir, ['init', '-q', '-b', 'main'])
  const baseFiles = docxToGladdoc(base)
  writeTree(dir, baseFiles)
  git(dir, ['add', '-A'])
  git(dir, ['commit', '-q', '-m', 'base'])
  for (const [branch, doc] of [
    ['A', a],
    ['B', b],
  ] as const) {
    git(dir, ['checkout', '-q', '-b', branch, 'main'])
    writeTree(dir, docxToGladdoc(doc, { previous: baseFiles }))
    git(dir, ['add', '-A'])
    git(dir, ['commit', '-q', '-m', branch])
  }
  git(dir, ['checkout', '-q', 'A'])
  if (git(dir, ['merge', '--no-edit', 'B']).status !== 0) return { merge: 'conflict', problems: [] }
  try {
    return { merge: 'clean', problems: s.check(await inspect(gladdocToDocx(readTree(dir)))) }
  } catch (e) {
    return { merge: 'clean', problems: ['cannot open: ' + (e as Error).message] }
  }
}

describe.skipIf(!hasGit)('.gladdoc in git', () => {
  it('git merge of two branches merges cleanly in at least the scenarios the proof of concept merged, and every clean merge reopens valid', async () => {
    const table: string[] = []
    const wrong: string[] = []
    for (const s of SCENARIOS) {
      const r = await run(s)
      table.push(`${s.id}: ${r.merge}${r.problems.length ? ' ' + r.problems.join('; ') : ''}`)
      if (r.merge === 'clean' && r.problems.length) wrong.push(`${s.id}: ${r.problems.join('; ')}`)
      if (s.expect === 'clean' && r.merge !== 'clean') wrong.push(`${s.id}: conflict`)
      if (s.expect === 'conflict' && r.merge !== 'conflict')
        wrong.push(`${s.id}: merged a genuine conflict`)
    }
    // the scenario table, for a report: GLADDOC_MERGE_TABLE=<file>
    if (process.env.GLADDOC_MERGE_TABLE)
      writeFileSync(process.env.GLADDOC_MERGE_TABLE, table.join('\n') + '\n')
    expect(wrong).toEqual([])
  }, 600_000)

  it('a one-word edit through the Docs engine changes one line and no ids', async () => {
    const base = fixture('02-lists')
    const before = docxToGladdoc(base)
    const after = docxToGladdoc(
      await edit(base, [{ op: 'findReplace', find: 'in date', replace: 'in-date' }]),
      { previous: before },
    )
    const lines = (f: GladdocFiles) => strFromU8(f.get('text/document.gdt')!).split('\n')
    const A = lines(before)
    const B = lines(after)
    const removed = A.filter((l) => !B.includes(l))
    const added = B.filter((l) => !A.includes(l))
    expect([removed.length, added.length]).toEqual([1, 1])
    expect(added[0]!.slice(0, 8)).toBe(removed[0]!.slice(0, 8))
    expect(added[0]).toContain('in-date')
    for (const [name, data] of after)
      if (name !== 'text/document.gdt')
        expect([name, strFromU8(data)]).toEqual([
          name,
          strFromU8(before.get(name) ?? new Uint8Array()),
        ])
  })
})
