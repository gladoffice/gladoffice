// SPDX-License-Identifier: Apache-2.0
// The words of a deleted or edited threaded comment leave the file: every part of the saved
// package is searched (docs/spec/editors/spreadsheet.md, notes).
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { applyCellEditsToXlsx } from '../src/gateway/xlsx-gateway'
import type { SheetNote } from '../src/gateway/xlsx-notes'
import type { StructuralOp } from '../src/gateway/xlsx-structure'

const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const MICROSOFT = 'http://schemas.microsoft.com/office/2017/10/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const THREADS = 'http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments'

const guid = (digit: string) => `{${digit.repeat(8)}-0000-0000-0000-${digit.repeat(12)}}`
const ADA = guid('A')
const BOB = guid('B')
const CY = guid('C')
const EVE = guid('E')

const rels = (...targets: (readonly [type: string, target: string])[]) =>
  `<Relationships xmlns="${PACKAGE}/relationships">` +
  targets
    .map(([type, to], n) => `<Relationship Id="rId${n + 1}" Type="${type}" Target="${to}"/>`)
    .join('') +
  '</Relationships>'

/** As Excel writes it: its line breaks are stored as CR LF, which XML reads as LF. */
const mirror = (root: string, ...replies: string[]) =>
  '[Threaded comment]\n\nYour version of Excel allows you to read this threaded comment.\n\nComment:\n    ' +
  [root, ...replies].join('\nReply:\n    ')

interface Entry {
  readonly ref: string
  readonly author: string
  readonly text: string
}

const commentsPart = (entries: readonly Entry[]) =>
  `<comments xmlns="${MAIN}"><authors>${entries.map((e) => `<author>${e.author}</author>`).join('')}</authors><commentList>` +
  entries
    .map(
      (e, n) =>
        `<comment ref="${e.ref}" authorId="${n}"><text><t>${e.text.replaceAll('\n', () => '\r\n')}</t></text></comment>`,
    )
    .join('') +
  '</commentList></comments>'

const vmlPart = (entries: readonly Entry[]) =>
  '<xml xmlns:v="urn:v" xmlns:x="urn:x">' +
  entries
    .map(
      ({ ref }) =>
        `<v:shape id="_x0000_s1${ref.slice(1)}"><x:ClientData ObjectType="Note"><x:Anchor>1, 15, 2, 2, 4, 15, 6, 2</x:Anchor>` +
        `<x:Row>${Number(ref.slice(1)) - 1}</x:Row><x:Column>${ref.charCodeAt(0) - 65}</x:Column></x:ClientData></v:shape>`,
    )
    .join('') +
  '</xml>'

const thread = (
  ref: string,
  id: string,
  person: string,
  text: string,
  parent = '',
  mentioned = '',
) =>
  `<threadedComment ref="${ref}" dT="2026-01-01T00:00:00.00" personId="${person}" id="${id}"${parent && ` parentId="${parent}"`}>` +
  `<text>${text}</text>${mentioned && `<mentions><mention mentionpersonId="${mentioned}" mentionId="${guid('F')}" startIndex="0" length="1"/></mentions>`}</threadedComment>`

const ON_DATA: Entry[] = [
  { ref: 'A2', author: `tc=${guid('1')}`, text: mirror('TOKENROOT', 'TOKENREPLY') },
  { ref: 'A3', author: 'Dan', text: 'Dan:\nplain' },
  { ref: 'C5', author: `tc=${guid('3')}`, text: mirror('stays') },
]
const ON_OTHER: Entry[] = [{ ref: 'B2', author: `tc=${guid('4')}`, text: mirror('OTHERWORDS') }]

async function workbook(change: (parts: Record<string, string>) => void): Promise<Buffer> {
  const sheetRels = (n: number) =>
    rels(
      [`${OFFICE}/comments`, `../comments${n}.xml`],
      [`${OFFICE}/vmlDrawing`, `../drawings/vmlDrawing${n}.vml`],
      [`${MICROSOFT}/threadedComment`, `../threadedComments/threadedComment${n}.xml`],
    )
  const sheet = (cell: string) =>
    `<worksheet xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheetData><row r="1"><c r="A1"><v>${cell}</v></c></row></sheetData><legacyDrawing r:id="rId2"/></worksheet>`
  const override = (part: string, type: string) =>
    `<Override PartName="/xl/${part}" ContentType="application/vnd.${type}+xml"/>`
  const parts: Record<string, string> = {
    '[Content_Types].xml':
      `<Types xmlns="${PACKAGE}/content-types"><Default Extension="xml" ContentType="application/xml"/>` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>' +
      [1, 2]
        .map(
          (n) =>
            override(`comments${n}.xml`, 'openxmlformats-officedocument.spreadsheetml.comments') +
            override(`threadedComments/threadedComment${n}.xml`, 'ms-excel.threadedcomments'),
        )
        .join('') +
      `${override('persons/person.xml', 'ms-excel.person')}</Types>`,
    '_rels/.rels': rels([`${OFFICE}/officeDocument`, 'xl/workbook.xml']),
    'xl/workbook.xml':
      `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/>` +
      '<sheet name="Other" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': rels(
      [`${OFFICE}/worksheet`, 'worksheets/sheet1.xml'],
      [`${OFFICE}/worksheet`, 'worksheets/sheet2.xml'],
      [`${MICROSOFT}/person`, 'persons/person.xml'],
    ),
    'xl/worksheets/sheet1.xml': sheet('1'),
    'xl/worksheets/sheet2.xml': sheet('2'),
    'xl/worksheets/_rels/sheet1.xml.rels': sheetRels(1),
    'xl/worksheets/_rels/sheet2.xml.rels': sheetRels(2),
    'xl/comments1.xml': commentsPart(ON_DATA),
    'xl/comments2.xml': commentsPart(ON_OTHER),
    'xl/drawings/vmlDrawing1.vml': vmlPart(ON_DATA),
    'xl/drawings/vmlDrawing2.vml': vmlPart(ON_OTHER),
    'xl/threadedComments/threadedComment1.xml':
      `<ThreadedComments xmlns="${THREADS}">` +
      thread('A2', guid('1'), ADA, 'TOKENROOT', '', EVE) +
      thread('A2', guid('2'), BOB, 'TOKENREPLY', guid('1')) +
      `${thread('C5', guid('3'), CY, 'stays')}</ThreadedComments>`,
    'xl/threadedComments/threadedComment2.xml': `<ThreadedComments xmlns="${THREADS}">${thread('B2', guid('4'), BOB, 'OTHERWORDS')}</ThreadedComments>`,
    'xl/persons/person.xml':
      `<personList xmlns="${THREADS}">` +
      [
        ['Ada', ADA],
        ['Bob', BOB],
        ['Cy', CY],
        ['Eve', EVE],
      ]
        .map(([name, id]) => `<person displayName="${name}" id="${id}" userId="${name}@x"/>`)
        .join('') +
      '</personList>',
  }
  change(parts)
  const zip = new JSZip()
  for (const [path, xml] of Object.entries(parts)) zip.file(path, xml)
  return zip.generateAsync({ type: 'nodebuffer' })
}

/** The notes as the editor sends them: author and text of the comments part. */
const note = ({ ref, author, text }: Entry): SheetNote => ({
  row: Number(ref.slice(1)) - 1,
  column: ref.charCodeAt(0) - 65,
  author,
  text,
})
const [MARKED, DAN, KEPT] = ON_DATA.map(note) as [SheetNote, SheetNote, SheetNote]
const removeRow = (index: number): StructuralOp => ({ kind: 'remove-rows', index, count: 1 })

async function save({
  notes,
  ops = [],
  plan = {},
  sheetName = 'Data',
  change = () => {},
}: {
  notes?: readonly SheetNote[]
  ops?: readonly StructuralOp[]
  plan?: { additions?: { name: string; sourceSheetName: string }[]; removals?: string[] }
  sheetName?: string
  change?: (parts: Record<string, string>) => void
}): Promise<Record<string, string>> {
  const additions = plan.additions ?? []
  const removals = plan.removals ?? []
  const saved = await applyCellEditsToXlsx(
    await workbook(change),
    [],
    ops.length ? [{ sheetName: 'Data', ops }] : [],
    [],
    {
      renames: [],
      additions,
      removals,
      order: [
        ...['Data', 'Other'].filter((name) => !removals.includes(name)),
        ...additions.map((a) => a.name),
      ],
    },
    [],
    [],
    [],
    [],
    [],
    null,
    [],
    notes ? [{ sheetName, notes }] : [],
  )
  const zip = await JSZip.loadAsync(saved.buffer)
  const parts: Record<string, string> = {}
  for (const [path, entry] of Object.entries(zip.files))
    if (!entry.dir) parts[path] = await entry.async('text')
  return parts
}

const holding = (parts: Record<string, string>, token: string) =>
  Object.keys(parts).filter((path) => parts[path]!.includes(token))
const refs = (xml: string | undefined, element: string) =>
  [...(xml ?? '').matchAll(new RegExp(`<${element} ref="([^"]*)"`, 'g'))].map((m) => m[1])
const authorOf = (xml: string, ref: string) => {
  const id = Number(new RegExp(`ref="${ref}" authorId="(\\d+)"`).exec(xml)![1])
  return [...xml.matchAll(/<author>([^<]*)/g)][id]![1]
}
const COMMENTS = 'xl/comments1.xml'
const THREADED = 'xl/threadedComments/threadedComment1.xml'
const PERSONS = 'xl/persons/person.xml'

function expectGone(parts: Record<string, string>) {
  for (const token of ['TOKENROOT', 'TOKENREPLY', 'Ada', ADA, 'Eve', EVE])
    expect([token, holding(parts, token)]).toEqual([token, []])
}

describe('a deleted threaded comment', () => {
  it('leaves no word, no reply and no person nobody else names in any part', async () => {
    const parts = await save({ notes: [DAN, KEPT] })
    expectGone(parts)
    expect(refs(parts[THREADED], 'threadedComment')).toEqual(['C5'])
    // Bob wrote on the other sheet too
    expect(parts[PERSONS]).toContain('displayName="Bob"')
    expect(parts[PERSONS]).toContain('displayName="Cy"')
  })

  it('takes the empty part with its relationship and content type', async () => {
    const parts = await save({ notes: [DAN] })
    expectGone(parts)
    expect(holding(parts, 'threadedComment1.xml')).toEqual([])
    expect(holding(parts, 'Cy')).toEqual([])
    expect(parts[THREADED]).toBeUndefined()
    expect(parts[PERSONS]).toContain('displayName="Bob"')
  })

  it('goes with its row, also when another note takes its cell', async () => {
    const byEditor = await save({
      ops: [removeRow(1)],
      notes: [
        { ...DAN, row: 1 },
        { ...KEPT, row: 3 },
      ],
    })
    // the CLI sends no notes with a row it deletes: the gateway moves them itself
    const byCli = await save({ ops: [removeRow(1)] })
    for (const parts of [byEditor, byCli]) {
      expectGone(parts)
      expect(refs(parts[COMMENTS], 'comment')).toEqual(['A2', 'C4'])
      expect(authorOf(parts[COMMENTS]!, 'A2')).toBe('Dan')
      expect(refs(parts[THREADED], 'threadedComment')).toEqual(['C4'])
    }
    expect(byCli).toEqual(byEditor)
  })

  it('goes with its sheet, and the last one takes the list of people', async () => {
    const parts = await save({ plan: { removals: ['Data'] } })
    expectGone(parts)
    expect(holding(parts, 'Cy')).toEqual([])
    expect(parts[PERSONS]).toContain('displayName="Bob"')
    const none = await save({ plan: { removals: ['Other'] }, notes: [DAN] })
    expect(none[PERSONS]).toBeUndefined()
    expect(holding(none, 'person')).toEqual([])
    const second = 'xl/persons/person1.xml'
    const both = await save({
      notes: [DAN, KEPT],
      change: (files) => {
        files[second] = files[PERSONS]!
        files[PERSONS] = files[PERSONS]!.replace(/<person .*?\/>/, () => '')
        files['xl/_rels/workbook.xml.rels'] = files['xl/_rels/workbook.xml.rels']!.replace(
          '</Relationships>',
          () =>
            `<Relationship Id="rId9" Type="${MICROSOFT}/person" Target="persons/person1.xml"/></Relationships>`,
        )
      },
    })
    expect(holding(both, 'Ada')).toEqual([])
    expect(both[second]).toContain('Bob')
  })

  it('gives its cell to a note written there anew, under the name of who wrote it', async () => {
    const parts = await save({ notes: [{ ...MARKED, author: '', text: 'new' }, DAN, KEPT] })
    expectGone(parts)
    expect(authorOf(parts[COMMENTS]!, 'A2')).toBe('')
    expect(refs(parts[THREADED], 'threadedComment')).toEqual(['C5'])
  })
})

describe('an edited threaded comment', () => {
  it('becomes an ordinary note, as nobody else may write in a thread', async () => {
    const text = MARKED.text.replace('TOKENROOT', () => 'corrected')
    const parts = await save({ notes: [{ ...MARKED, text }, DAN, KEPT] })
    expect(holding(parts, 'TOKENROOT')).toEqual([])
    expect(parts[COMMENTS]).toContain('>corrected\nBob: TOKENREPLY</t>')
    // the first comment's words are not Ada's any more
    expect(authorOf(parts[COMMENTS]!, 'A2')).toBe('')
    expect(refs(parts[THREADED], 'threadedComment')).toEqual(['C5'])
    expect(holding(parts, EVE)).toEqual([])
  })

  // the words between the comments are in the language of the Excel that wrote them
  const long = (first: string, ...replies: string[]) =>
    mirror(first, ...replies).replaceAll('Reply:', () => 'Antwort:')
  const LONG: Entry = { ref: 'A2', author: `tc=${guid('1')}`, text: long('first', 'yes', 'no') }
  const saveLong = async (text: string, replies = ['yes', 'no']) => {
    const change = (files: Record<string, string>) => {
      files[COMMENTS] = commentsPart([{ ...LONG, text: long('first', ...replies) }])
      files[THREADED] =
        `<ThreadedComments xmlns="${THREADS}">` +
        thread('A2', guid('1'), ADA, 'first') +
        thread('A2', guid('2'), BOB, replies[0]!, guid('1')) +
        `${thread('A2', guid('3'), CY, replies[1]!, guid('1'))}</ThreadedComments>`
    }
    const xml = (await save({ change, notes: [{ ...note(LONG), text }] }))[COMMENTS]!
    return [authorOf(xml, 'A2'), /<t[^>]*>([^<]*)<\/t>/.exec(xml)![1]]
  }

  it.each([
    ['one reworded', ['first', 'maybe', 'no'], 'Ada', 'first\nAntwort:\n    maybe\nCy: no'],
    ['reordered', ['first', 'no', 'yes'], 'Ada', 'first\nCy: no\nBob: yes'],
    ['one taken out', ['first', 'no'], 'Ada', 'first\nCy: no'],
    ['one out and one new', ['first', 'no', 'new'], 'Ada', 'first\nCy: no\nAntwort:\n    new'],
    ['one twice', ['first', 'yes', 'yes'], 'Ada', 'first\nBob: yes\nAntwort:\n    yes'],
    ['the first reworded', ['at first', 'yes', 'no'], '', 'at first\nBob: yes\nCy: no'],
  ])('names a writer only before exactly their words: %s', async (_what, said, author, text) => {
    expect(await saveLong(long(said[0]!, ...said.slice(1)))).toEqual([author, text])
  })

  it('gives no name to words of two people when one of them is gone', async () => {
    const same = ['yes', 'yes']
    expect(await saveLong(long('first', 'yes'), same)).toEqual(['Ada', 'first\nAntwort:\n    yes'])
    expect(await saveLong(long('new', ...same), same)).toEqual(['', 'new\nBob: yes\nCy: yes'])
  })

  it('is read without the notice too, and new words hold no name', async () => {
    const plain = LONG.text.slice(LONG.text.indexOf('first'))
    expect(await saveLong(plain)).toEqual(['Ada', 'first\nBob: yes\nCy: no'])
    expect(await saveLong('not at first')).toEqual(['', 'not at first'])
  })
})

describe('threads that stay', () => {
  it('are left alone by an edit of another note, and moved with their replies', async () => {
    const edited = await save({ notes: [MARKED, { ...DAN, text: 'other' }, KEPT] })
    const before = await save({ notes: [MARKED, DAN, KEPT] })
    expect(edited[THREADED]).toBe(before[THREADED])
    expect(edited[PERSONS]).toBe(before[PERSONS])
    expect(authorOf(edited[COMMENTS]!, 'A2')).toBe(MARKED.author)
    const moved = await save({ ops: [{ kind: 'insert-rows', index: 0, count: 2 }] })
    expect(refs(moved[THREADED], 'threadedComment')).toEqual(['A4', 'A4', 'C7'])
    expect(refs(moved[COMMENTS], 'comment')).toEqual(['A4', 'A5', 'C7'])
    expect(moved['xl/drawings/vmlDrawing1.vml']).toContain('<x:Row>3</x:Row>')
  })

  it("are a copied sheet's own, and a deleted one leaves the copy only", async () => {
    const plan = { additions: [{ name: 'Copy', sourceSheetName: 'Data' }] }
    const copy = await save({ plan })
    expect(holding(copy, 'TOKENREPLY')).toHaveLength(4)
    expect(new Set(holding(copy, guid('1')))).toEqual(new Set([COMMENTS, THREADED]))
    // the editor sends the copy's notes under the threads they were copied from
    const parts = await save({ plan, notes: [DAN, KEPT], sheetName: 'Copy' })
    expect(new Set(holding(parts, 'TOKENREPLY'))).toEqual(new Set([COMMENTS, THREADED]))
    const own = holding(parts, 'stays').filter((path) => path.includes('threadedComment'))
    expect(own).toHaveLength(2)
    const legacy = holding(parts, 'stays').find(
      (p) => /comments[^/]*\.xml$/.test(p) && p !== COMMENTS && !p.includes('threaded'),
    )!
    const id = authorOf(parts[legacy]!, 'C5')!.slice(3)
    expect(holding(parts, id)).toContain(own.find((path) => path !== THREADED))
  })

  it('are known in a copied sheet by the thread they were copied from, where rows moved too', async () => {
    const twins = [
      { ref: 'A2', author: `tc=${guid('1')}`, text: mirror('ok', 'fine') },
      { ref: 'A3', author: `tc=${guid('3')}`, text: mirror('ok', 'fine') },
    ]
    const change = (files: Record<string, string>) => {
      files[COMMENTS] = commentsPart(twins)
      files['xl/drawings/vmlDrawing1.vml'] = vmlPart(twins)
      files[THREADED] =
        `<ThreadedComments xmlns="${THREADS}">` +
        thread('A2', guid('1'), ADA, 'ok') +
        thread('A2', guid('2'), BOB, 'fine', guid('1')) +
        thread('A3', guid('3'), CY, 'ok') +
        `${thread('A3', guid('5'), EVE, 'fine', guid('3'))}</ThreadedComments>`
    }
    const plan = { additions: [{ name: 'Copy', sourceSheetName: 'Data' }] }
    const [ada, cy] = twins.map(note) as [SheetNote, SheetNote]
    // a row above them; the second one, now at the cell the notes were sorted from, was edited
    const parts = await save({
      change,
      plan,
      sheetName: 'Copy',
      notes: [
        { ...cy, row: 1 },
        { ...ada, row: 3, text: `${ada.text}!` },
      ],
    })
    const rels = parts['xl/worksheets/_rels/sheet3.xml.rels'] ?? Object.keys(parts).join()
    const part = (folder: string) => `xl/${new RegExp(`${folder}\\d+\\.xml`).exec(rels)?.[0]}`
    const threads = parts[part('threadedComments/threadedComment')]!
    expect(
      [...threads.matchAll(/ref="(\w+)"[^>]*personId="([^"]*)"/g)].map((m) => m.slice(1)),
    ).toEqual([
      ['A2', CY],
      ['A2', EVE],
    ])
    const legacy = parts[part('comments')]!
    expect(legacy).toContain('>ok\nReply:\n    fine!</t>')
    expect(authorOf(legacy, 'A4')).toBe('Ada')
  })
})

describe('notes', () => {
  it('leave no name of a deleted writer in the list, and the others keep their places', async () => {
    const parts = await save({ notes: [MARKED, KEPT] })
    expect(holding(parts, 'Dan')).toEqual([])
    expect(authorOf(parts[COMMENTS]!, 'C5')).toBe(KEPT.author)
  })

  it("are looked for in the drawing their sheet names, not in the header pictures'", async () => {
    const RELS = 'xl/worksheets/_rels/sheet1.xml.rels'
    const header = '<xml xmlns:v="urn:v"><v:shape id="LH"></v:shape></xml>'
    const parts = await save({
      notes: [MARKED, { ...DAN, text: 'other' }, KEPT],
      change: (files) => {
        files['xl/drawings/header.vml'] = header
        files[RELS] = files[RELS]!.replace(
          '<Relationship ',
          () =>
            `<Relationship Id="rId9" Type="${OFFICE}/vmlDrawing" Target="../drawings/header.vml"/><Relationship `,
        )
      },
    })
    expect(parts['xl/drawings/header.vml']).toBe(header)
    expect(parts['xl/drawings/vmlDrawing1.vml']!.match(/ObjectType="Note"/g)).toHaveLength(3)
  })

  it('leave a strict file too, and a new one is written in its namespace', async () => {
    const strict = (xml: string) =>
      xml
        .replaceAll(MAIN, () => 'http://purl.oclc.org/ooxml/spreadsheetml/main')
        .replaceAll(OFFICE, () => 'http://purl.oclc.org/ooxml/officeDocument/relationships')
    const change = (files: Record<string, string>) => {
      for (const path of ['xl/worksheets/_rels/sheet1.xml.rels', COMMENTS])
        files[path] = strict(files[path]!)
    }
    expect((await save({ change, notes: [] }))[COMMENTS]).toBeUndefined()
    const parts = await save({ change, notes: [{ ...DAN, text: 'other' }] })
    expectGone(parts)
    expect(parts[COMMENTS]).toContain('xmlns="http://purl.oclc.org/ooxml/spreadsheetml/main"')
    expect(Object.keys(parts).filter((path) => /comments\d+\.xml/.test(path))).toHaveLength(2)
  })
})
