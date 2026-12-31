// SPDX-License-Identifier: Apache-2.0
// A block with a comment moved under Track Changes (docs/spec/docs-source-roundtrip.md, Fields and
// comment ranges stay): saved, each of its two places has a whole comment.
import { moveBlocks } from '@gladoffice/docs-core/editor/move-block'
import {
  acceptAllRevisions,
  applyRevisions,
  collectRevisions,
  rejectAllRevisions,
} from '@gladoffice/docs-core/editor/revisions'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { fixture } from './helpers/agent-controller-fixture'
import { after, run } from './helpers/checked-save'

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const W14 = 'http://schemas.microsoft.com/office/word/2010/wordml'
const start = (id: number) => `<w:commentRangeStart w:id="${id}"/>`
const end = (id: number) =>
  `<w:commentRangeEnd w:id="${id}"/><w:r><w:commentReference w:id="${id}"/></w:r>`
const p = (content: string) => `<w:p>${content}</w:p>`
const table = (...cells: string[]) =>
  `<w:tbl><w:tblPr/><w:tblGrid>${cells.map(() => '<w:gridCol w:w="2000"/>').join('')}</w:tblGrid>` +
  `<w:tr>${cells.map((cell) => `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${p(cell)}</w:tc>`).join('')}</w:tr></w:tbl>`

/** `replies`: comment 2 answers comment 1 */
const file = (bodyXml: string, replies = false) =>
  buildDocx({
    bodyXml,
    extraRels:
      '<Relationship Id="rIdComments" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>' +
      (replies
        ? '<Relationship Id="rIdExtended" Type="http://schemas.microsoft.com/office/2011/relationships/commentsExtended" Target="commentsExtended.xml"/>'
        : ''),
    extraParts: [
      {
        path: 'word/comments.xml',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml',
        xml: `<w:comments xmlns:w="${W}" xmlns:w14="${W14}">${[1, 2]
          .slice(0, replies ? 2 : 1)
          .map(
            (id) =>
              `<w:comment w:id="${id}" w:author="Ann"><w:p w14:paraId="0000000${id}">${run('Check this')}</w:p></w:comment>`,
          )
          .join('')}</w:comments>`,
      },
      ...(replies
        ? [
            {
              path: 'word/commentsExtended.xml',
              contentType:
                'application/vnd.openxmlformats-officedocument.wordprocessingml.commentsExtended+xml',
              xml: `<w15:commentsEx xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml"><w15:commentEx w15:paraId="00000001" w15:done="0"/><w15:commentEx w15:paraId="00000002" w15:paraIdParent="00000001" w15:done="0"/></w15:commentsEx>`,
            },
          ]
        : []),
    ],
  })

type File = Awaited<ReturnType<typeof fixture>>
const reopen = async (from: File) => fixture((await from.serialize()).bytes)

/** the body's blocks in order: the text, `s`, `e` and `r` where a comment starts, ends and is named */
async function look(from: File) {
  const zip = await JSZip.loadAsync((await from.serialize()).bytes)
  const body = await zip.file('word/document.xml')!.async('string')
  const comments = await zip.file('word/comments.xml')!.async('string')
  const texts = new Map(
    [...comments.matchAll(/<w:comment\s[^>]*w:id="(\d+)".*?<\/w:comment>/gs)].map(([xml, id]) => [
      id,
      xml.replace(/<[^>]*>/g, ''),
    ]),
  )
  const seen = new Set<string>()
  const blocks = [...body.matchAll(/<w:tbl>.*?<\/w:tbl>|<w:p[ >].*?<\/w:p>/gs)].map(([xml]) =>
    [
      ...xml.matchAll(
        /<w:comment(RangeStart|RangeEnd|Reference)[^>]*w:id="(\d+)"|<w:(?:t|delText)[ >][^<]*/g,
      ),
    ]
      .map(([tag, kind, id]) => {
        if (!kind) return tag.slice(tag.indexOf('>') + 1)
        expect(texts.get(id!)).toBe('Check this')
        seen.add(id!)
        return { RangeStart: '[', RangeEnd: ']', Reference: '*' }[kind]
      })
      .join(''),
  )
  // no comment without its place
  expect([...texts.keys()].sort()).toEqual([...seen].sort())
  return blocks
}

function move(from: File, text: string, dir: 1 | -1, author = 'Ann') {
  const { editor } = from.controller
  Object.assign(editor.storage.trackChanges, { enabled: true, author })
  editor.commands.setTextSelection(after(editor, text, 1))
  expect(moveBlocks(editor, dir)).toBe(true)
}

const kinds = {
  'a table with a comment in a cell': [table(`${start(1)}${run('Here')}${end(1)}`), '[Here]*'],
  'a table with a comment over two cells': [
    table(`${start(1)}${run('Here')}`, `${run('There')}${end(1)}`),
    '[HereThere]*',
  ],
  'a paragraph with a comment': [p(`${start(1)}${run('Here')}${end(1)}`), '[Here]*'],
} as const

for (const [name, [xml, whole]] of Object.entries(kinds))
  for (const dir of [1, -1] as const)
    // the neighbour is what a move takes out, so each of the two is moved past the other
    for (const picked of ['Here', 'Plain'])
      it(`${name}, moved ${dir > 0 ? 'down' : 'up'} by the ${picked} block, keeps it when reopened`, async () => {
        const isFirst = (picked === 'Here') === dir > 0
        const blocks = isFirst ? [xml, p(run('Plain'))] : [p(run('Plain')), xml]
        const from = await fixture(await file(p(run('Top')) + blocks.join('') + p(run('Tail'))))
        const [before, listed] = [await look(from), from.controller.comments]
        move(from, picked, dir)
        const pending = await reopen(from)
        const count = (await look(pending)).filter((text) => text === whole).length
        expect(count).toBe(picked === 'Plain' ? 2 : 1)
        for (const [settle, middle] of [
          [rejectAllRevisions, before.slice(1, 3)],
          [acceptAllRevisions, before.slice(1, 3).reverse()],
        ] as const) {
          const want = ['Top', ...middle, 'Tail']
          const later = await fixture((await from.serialize()).bytes)
          settle(later.controller.editor)
          expect(await look(later)).toEqual(want)
          expect(await look(await reopen(later))).toEqual(want)
        }
        // the session itself goes on with the one comment, and Undo gives the file of before
        expect(from.controller.comments).toEqual(listed)
        from.controller.editor.commands.undo()
        expect(await look(from)).toEqual(before)
      })

const commented = table(`${start(1)}${run('Here')}${end(1)}`)
const plain = p(run('Plain'))

it('a moved comment takes its replies along, each under an id of its own', async () => {
  const body =
    plain + table(`${start(1)}${start(2)}${run('Here')}${end(1)}${end(2)}`) + p(run('Tail'))
  const from = await fixture(await file(body, true))
  expect(from.controller.comments.map(({ parentId }) => parentId)).toEqual([undefined, '1'])
  move(from, 'Plain', 1)
  const { comments } = (await reopen(from)).controller
  expect(comments.map(({ id, parentId }) => [id, parentId])).toEqual([
    ['1', undefined],
    ['2', '1'],
    ['3', undefined],
    ['4', '3'],
  ])
})

it('moved by one and then by another, every place has a whole comment', async () => {
  // a table needs a paragraph after it, so it does not go last
  const rest = ['Tail', 'End', 'Last'].map((text) => p(run(text))).join('')
  const from = await fixture(await file(plain + commented + rest))
  const before = await look(from)
  move(from, 'Tail', -1)
  move(from, 'End', -1, 'Bob')
  const saved = await reopen(from)
  // struck by Ann, inserted by Ann and struck by Bob, inserted by Bob
  expect((await look(saved)).filter((text) => text.includes('Here'))).toEqual(
    Array(3).fill('[Here]*'),
  )
  rejectAllRevisions(saved.controller.editor)
  expect(await look(saved)).toEqual(before)
})

for (const [name, block] of [
  ['table', commented],
  ['paragraph', p(`${start(1)}${run('Here')}${end(1)}`)],
])
  for (const kind of ['ins', 'del'])
    for (const mode of ['accept', 'reject'] as const)
      it(`a moved ${name} with one half settled (${mode} ${kind}) saves no range over both`, async () => {
        const from = await fixture(await file(plain + block + p(run('Tail'))))
        move(from, 'Plain', 1)
        const { editor } = from.controller
        const change = collectRevisions(editor.state.doc).find((r) =>
          r.kind.toLowerCase().endsWith(kind),
        )!
        applyRevisions(editor, [change], mode)
        const left = (kind === 'ins') === (mode === 'accept') ? 2 : 1
        const held = (await look(await reopen(from))).filter((text) => text.includes('Here'))
        expect(held).toEqual(Array(left).fill('[Here]*'))
      })

for (const [kind, mode] of [
  ['ins', 'accept'],
  ['del', 'reject'],
] as const)
  it(`a moved paragraph typed in once its ${kind} half is settled (${mode}) saves no range over both`, async () => {
    const from = await fixture(
      await file(plain + p(`${start(1)}${run('Here')}${end(1)}`) + p(run('Tail'))),
    )
    move(from, 'Plain', 1)
    const { editor } = from.controller
    const settle = (of: string, how: 'accept' | 'reject') =>
      applyRevisions(
        editor,
        collectRevisions(editor.state.doc).filter((r) => r.kind.toLowerCase().endsWith(of)),
        how,
      )
    settle(kind, mode)
    editor.commands.insertContentAt(after(editor, 'He'), 'X')
    const held = async () =>
      (await look(await reopen(from))).filter((text) => /H.*e/.test(text)).sort()
    expect(await held()).toEqual(['[HeXre]*', '[Here]*'])
    editor.commands.undo()
    settle(kind === 'ins' ? 'del' : 'ins', kind === 'ins' ? 'reject' : 'accept')
    expect(collectRevisions(editor.state.doc)).toEqual([])
    expect(await held()).toEqual(['[Here]*', '[Here]*'])
  })

it('a reply without a mark in the text goes along with its moved comment', async () => {
  const block = p(`${start(1)}${run('Here')}${end(1)}`)
  const from = await fixture(await file(plain + block + p(run('Tail')), true))
  move(from, 'Plain', 1)
  const saved = await reopen(from)
  acceptAllRevisions(saved.controller.editor)
  const last = await reopen(saved)
  let id: unknown
  last.controller.editor.state.doc.descendants(({ marks }) => {
    id ??= marks.find(({ type }) => type.name === 'comment')?.attrs.ids
  })
  const { comments } = last.controller
  expect(comments.filter(({ parentId }) => parentId).map(({ parentId }) => parentId)).toEqual([id])
})

it('a commented paragraph split in two like halves, the first deleted, keeps one comment', async () => {
  const from = await fixture(await file(p(`${start(1)}${run('YesYes')}${end(1)}`) + p(run('Tail'))))
  const { editor } = from.controller
  editor.commands.setTextSelection(after(editor, 'Yes'))
  editor.commands.splitBlock()
  editor.storage.trackChanges.enabled = true
  editor.commands.deleteRange({ from: 1, to: 6 })
  expect(collectRevisions(editor.state.doc)).toHaveLength(1)
  expect((await reopen(from)).controller.comments).toHaveLength(1)
})

it('a table that holds one end of a comment leaves the range with the struck one', async () => {
  const body = p(start(1) + run('First')) + plain + table(run('Here') + end(1)) + p(run('Tail'))
  const from = await fixture(await file(body))
  const before = await look(from)
  move(from, 'Plain', 1)
  const later = await reopen(from)
  expect((await look(later)).join('|')).toMatch(/^\[First\|.*Here\]\*/)
  rejectAllRevisions(later.controller.editor)
  expect(await look(later)).toEqual(before)
})

it('a comment over text partly struck stays one', async () => {
  const from = await fixture(await file(p(`${start(1)}${run('Here and there')}${end(1)}`)))
  const { editor } = from.controller
  editor.storage.trackChanges.enabled = true
  const at = after(editor, 'Here', 0)
  editor.commands.deleteRange({ from: at, to: at + 4 })
  editor.commands.insertContentAt(at + 8, 'typed')
  expect((await reopen(from)).controller.comments).toHaveLength(1)
})
