// SPDX-License-Identifier: Apache-2.0
// Replace All in headers, footers, notes and text boxes (docs-navigation-ui.md; docs-word-fidelity.md, 10).
import { countTrackedChangesXml } from '@gladoffice/docx-engine'
import JSZip from 'jszip'
import type { Node as PmNode } from '@tiptap/pm/model'
import { flushSync } from 'svelte'
import { expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { PLACES } from '../../../packages/docx-engine/tests/helpers/tracked-places'
import { fixture } from './helpers/agent-controller-fixture'

/** "Kept" in the body, a header, a footer, a footnote and a text box */
async function open(track = false, more = '') {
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
  const file = await fixture(bytes)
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

it('counts a text box or nested table only where the document still holds it', async () => {
  const without = async (gone: (node: PmNode) => boolean) => {
    const { controller, parts, replaceAll } = await open(false, PLACES['nested table']!.bodyXml)
    const { doc, tr } = controller.editor.state
    doc.forEach((node, pos) => {
      if (gone(node)) tr.delete(tr.mapping.map(pos), tr.mapping.map(pos + node.nodeSize))
    })
    controller.editor.view.dispatch(tr)
    const count = await replaceAll('Kept', 'Changed')
    expect(holding(await parts(), 'Kept')).toEqual([])
    return count
  }
  expect(await without(() => false)).toBe(5)
  expect(await without((node) => !!node.attrs.textboxes)).toBe(4)
  expect(await without((node) => node.type.name === 'docTable')).toBe(4)
})

it("the assistant's findReplace without a target does the same, and says where the text stays", async () => {
  const { call, undo, parts, stores } = await open()
  const before = await parts()
  stores.read().headerFooter!.set({ kind: 'footer', view: 'default', text: 'Kept too' })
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
