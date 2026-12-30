// SPDX-License-Identifier: Apache-2.0
// Replace All in headers, footers, notes and text boxes (docs-navigation-ui.md; docs-word-fidelity.md, 10).
import { countTrackedChangesXml } from '@gladoffice/docx-engine'
import JSZip from 'jszip'
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import { placesLeft } from '@gladoffice/docs-core/editor/unsettled-changes'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { PLACES } from '../../../packages/docx-engine/tests/helpers/tracked-places'
import { fixture } from './helpers/agent-controller-fixture'

/** "Kept" in the body, a header, a footer, a footnote and a text box */
async function open(track = false, more = '', options?: Parameters<typeof fixture>[1]) {
  const plain = (xml?: string) =>
    (xml ?? '')
      .replace(/<w:ins\b.*?<\/w:ins>|<w:del\b.*?<\/w:del>/g, '')
      .replace(/>Text</g, '>Kept<')
  const note = PLACES.footnote!
  const bytes = new Uint8Array(
    await buildDocx({
      ...note,
      bodyXml:
        plain(note.bodyXml) +
        plain(PLACES['text box']!.bodyXml).split('</w:p>').slice(1).join('</w:p>') +
        plain(more),
      extraParts: note.extraParts!.map((part) => ({ ...part, xml: plain(part.xml) })),
      headerXml: plain(PLACES.header!.headerXml),
      footerXml: plain(PLACES.header!.headerXml),
    }),
  )
  const file = await fixture(bytes, options)
  const parts = async (): Promise<Record<string, string>> => {
    const zip = await JSZip.loadAsync((await file.serialize()).bytes)
    const names = Object.keys(zip.files).filter((name) => /^word\/(doc|head|foot).*xml$/.test(name))
    return Object.fromEntries(
      await Promise.all(names.map(async (name) => [name, await zip.file(name)!.async('string')])),
    )
  }
  if (track) file.controller.setTrackChanges(true)
  flushSync()
  /** as the Find panel does it */
  const replaceAll = async (find: string, replace: string) => {
    const { editor } = file.controller
    const { tr } = editor.state
    editor.state.doc.descendants((node, pos) => {
      if (node.text === find && !node.marks.some(({ type }) => type.name === 'del'))
        tr.insertText(replace, tr.mapping.map(pos), tr.mapping.map(pos + find.length))
    })
    if (tr.docChanged) editor.view.dispatch(tr)
    const count = await file.stores.replaceElsewhere(
      { find, replace, matchCase: true, wholeWord: false, mode: 'literal' },
      tr.docChanged,
    )
    flushSync()
    return count
  }
  return { ...file, parts, replaceAll }
}
const holding = (parts: Record<string, string>, word: string) =>
  Object.keys(parts)
    .filter((name) => parts[name]!.includes(`${word}</w:t>`))
    .sort()

it('Replace All also replaces in headers, footers, notes and text boxes, in one Undo step', async () => {
  const { controller, parts, replaceAll } = await open()
  const before = await parts()
  expect(holding(before, 'Kept')).toHaveLength(4)
  expect(await replaceAll('Kept', 'Changed')).toBe(4)
  const after = await parts()
  expect(holding(after, 'Kept')).toEqual([])
  expect(holding(after, 'Changed')).toHaveLength(4)
  expect(controller.editor.commands.undo()).toBe(true)
  flushSync()
  expect(await parts()).toEqual(before)
  expect(controller.editor.can().undo()).toBe(false)
  expect(controller.editor.commands.redo()).toBe(true)
  flushSync()
  expect(await parts()).toEqual(after)
})

it('with Track Changes on every one is a tracked change, which Reject All takes back', async () => {
  const { controller, parts, replaceAll } = await open(true)
  const before = await parts()
  expect(await replaceAll('Kept', 'Changed')).toBe(4)
  const after = await parts()
  expect(Object.keys(after).filter((name) => countTrackedChangesXml(after[name]!))).toHaveLength(4)
  expect(after['word/document.xml']!.match(/<w:delText[^>]*>Kept/g)).toHaveLength(3)
  // struck text is no text any more
  expect(await replaceAll('Kept', 'Again')).toBe(0)
  controller.editor.commands.undo()
  flushSync()
  expect(await parts()).toEqual(before)
})

it('without an assistant, Reject All takes a tracked Replace All back in every place, and Undo each', async () => {
  // the assistant's surface installs the Undo of the stores too: here nothing has
  const { controller, parts, replaceAll } = await open(true, '', { stores: undefined })
  const before = await parts()
  expect(await replaceAll('Kept', 'Changed')).toBe(4)
  const tracked = await parts()
  expect(holding(tracked, 'Changed')).toHaveLength(4)
  expect(controller.revisionsElsewhere.map(([place]) => place).sort()).toEqual([
    'body',
    'footer',
    'footnotes',
    'header',
  ])
  controller.ribbonActions.onRejectRevision(true, placesLeft)
  await vi.waitFor(() => expect(controller.status).toBe('All changes rejected'), 20_000)
  flushSync()
  expect(controller.revisionsElsewhere).toEqual([])
  const rejected = await parts()
  expect(holding(rejected, 'Changed')).toEqual([])
  expect(holding(rejected, 'Kept')).toEqual(holding(before, 'Kept'))
  expect(Object.values(rejected).filter((xml) => countTrackedChangesXml(xml))).toEqual([])
  for (const was of [tracked, before]) {
    controller.editor.commands.undo()
    flushSync()
    expect(await parts()).toEqual(was)
  }
})

it('a header edited in this session stays as it is; the other places are replaced', async () => {
  const { controller, stores, parts, replaceAll } = await open()
  const { headerFooter } = stores.read()
  expect(headerFooter!.set({ kind: 'header', view: 'default', text: 'Kept here' })).toBeNull()
  flushSync()
  expect(await replaceAll('Kept', 'Changed')).toBe(2)
  const after = await parts()
  expect(Object.values(after).join('')).toContain('Kept here')
  expect(holding(after, 'Changed')).toEqual(['word/document.xml', 'word/footnotes.xml'])
  expect(controller.editor.can().undo()).toBe(true)
})

const FIELD = '<w:fldSimple w:instr="TITLE"><w:r><w:t>Acme</w:t></w:r></w:fldSimple>'
it.each([
  ['a   b', '  ', ' ', 'a  b', 1],
  ['aabb', 'ab', '', 'ab', 1],
  ['a    b', '  ', ' ', 'a  b', 2],
  [`Acme</w:t></w:r>${FIELD}<w:r><w:t>`, 'Acme', 'Acme Ltd', 'Acme LtdAcme', 1],
])(
  'a text box and a nested table with "%s", where the text is found again after it',
  async (text, find, replace, now, count) => {
    const more = PLACES['text box']!.bodyXml! + PLACES['nested table']!.bodyXml!
    const { parts, replaceAll } = await open(false, more.replaceAll('>Kept<', `>${text}<`))
    expect(await replaceAll(find, replace)).toBe(2 * count)
    const lines = (await parts())['word/document.xml']!.split('</w:p>')
    expect(lines.filter((line) => line.replace(/<[^>]*>/g, '') === now)).toHaveLength(2)
  },
)

it('Replace All in a nested table leaves the struck one beside it pending, on the page and in the file', async () => {
  const cell = (text: string) => `<w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`
  const row = (text: string, mark = '') => `<w:tr>${mark}${cell(text)}</w:tr>`
  const table = (rows: string) =>
    `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol/></w:tblGrid>${rows}</w:tbl>`
  const struck = '<w:trPr><w:del w:id="7" w:author="Ann"/></w:trPr>'
  const nested = table(row('Struck', struck)) + '<w:p/>' + table(row('Kept'))
  const outer = table(`<w:tr><w:tc>${nested}<w:p/></w:tc></w:tr>`) + '<w:p/>'
  const { controller, parts, replaceAll } = await open(false, outer)
  expect(await replaceAll('Kept', 'Changed')).toBe(5)
  const shown: string[] = []
  controller.editor.state.doc.descendants(
    ({ type, attrs }) =>
      void (
        type.name === 'docNestedTable' &&
        shown.push(...attrs.model.rows.map(([one]: { paras: string[] }[]) => one!.paras[0]))
      ),
  )
  expect(shown).toEqual(['Struck', 'Changed'])
  const xml = (await parts())['word/document.xml']!
  expect(xml).toMatch(/<w:trPr><w:del [^>]*w:author="Ann"/)
  expect(xml).toContain('Struck</w:t>')
})

it("the assistant's findReplace without a target does the same, and says where the text stays", async () => {
  const { call, undo, parts, stores } = await open()
  const before = await parts()
  stores.read().headerFooter!.set({ kind: 'footer', view: 'default', text: 'Kept too' })
  // the footer is the user's edit: the assistant looks before it writes
  await call('get_document_context', {})
  const op = { op: 'findReplace', find: 'Kept', replace: 'Changed' }
  const { output } = await call('apply_ops', { ops: [op] })
  expect(output).toContain(
    'op #0 findReplace: 2 replaced in headers, footers, notes and text boxes',
  )
  expect(output).toMatch(/matches remain where .*reach: .*footer/)
  expect(holding(await parts(), 'Changed')).toEqual(['word/document.xml', 'word/footnotes.xml'])
  await undo()
  flushSync()
  expect((await parts())['word/footnotes.xml']).toBe(before['word/footnotes.xml'])
})
