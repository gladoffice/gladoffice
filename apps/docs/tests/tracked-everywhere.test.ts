// SPDX-License-Identifier: Apache-2.0
// Accept All and Reject All in every place a Word file keeps tracked changes
// (docs-word-fidelity.md, 10).
import { countTrackedChangesXml } from '@gladoffice/docx-engine'
import JSZip from 'jszip'
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { PLACES, PLAIN } from '../../../packages/docx-engine/tests/helpers/tracked-places'
import { fixture } from './helpers/agent-controller-fixture'

const ALL = { accept: 'All changes accepted', reject: 'All changes rejected' }

/** the parts of the file as text */
async function partsOf(bytes: Uint8Array): Promise<Record<string, string>> {
  const files = Object.values((await JSZip.loadAsync(bytes)).files).filter((file) => !file.dir)
  return Object.fromEntries(
    await Promise.all(files.map(async (file) => [file.name, await file.async('string')])),
  )
}
const pending = (parts: Record<string, string>) =>
  Object.keys(parts).filter((name) => countTrackedChangesXml(parts[name]!))
const words = (parts: Record<string, string>) =>
  ['new', 'old'].filter((word) => Object.values(parts).some((xml) => xml.includes(`${word}</w:t>`)))

async function open(name: string, change = (options: (typeof PLACES)[string]) => options) {
  const bytes = new Uint8Array(await buildDocx(change(PLACES[name]!)))
  const file = await fixture(bytes)
  const parts = async () => partsOf((await file.serialize()).bytes)
  const all = async (action: 'accept' | 'reject', says: string = ALL[action]) => {
    file.controller.setStatus('')
    const { onAcceptRevision, onRejectRevision } = file.controller.ribbonActions
    ;(action === 'accept' ? onAcceptRevision : onRejectRevision)(true)
    await vi.waitFor(() => expect(file.controller.status).toContain(says), 15_000)
    flushSync()
  }
  return { ...file, bytes, parts, all }
}

for (const action of ['accept', 'reject'] as const)
  for (const name of Object.keys(PLACES)) {
    it(`${action} all settles it, and one Undo and Redo take it back and forth: ${name}`, async () => {
      const { controller, bytes, parts, all } = await open(name)
      const before = await partsOf(bytes)
      const listed = controller.revisionsElsewhere
      const [part] = pending(before)
      const place = part!.replace(/word\/|\d*\.xml/g, '').replace('document', 'body')
      // the editor lists a content control's own
      if (name === 'content control') {
        expect(listed).toEqual([])
        expect(controller.revisionCount).toBeGreaterThan(0)
      } else expect(listed).toEqual([[place, countTrackedChangesXml(before[part!]!)]])
      await all(action)
      expect(controller.revisionsElsewhere).toEqual([])
      const after = await parts()
      expect(pending(after)).toEqual([])
      const held = pending(before)
      expect(Object.keys(before).filter((part) => before[part] !== after[part])).toEqual(held)
      if (before[held[0]!]!.includes('delText'))
        expect(words(after)).toEqual([action === 'accept' ? 'new' : 'old'])

      expect(controller.editor.commands.undo()).toBe(true)
      flushSync()
      expect(await parts()).toEqual(before)
      expect(controller.revisionsElsewhere).toEqual(listed)
      expect(controller.editor.can().undo()).toBe(false)
      expect(controller.editor.commands.redo()).toBe(true)
      flushSync()
      expect(await parts()).toEqual(after)
    })

    it(`the assistant's ${action}_changes settles it in one Undo: ${name}`, async () => {
      const { bytes, parts, call, undo } = await open(name)
      const before = await partsOf(bytes)
      const { output } = await call(`${action}_changes`, { all: true })
      expect(output).not.toContain('also stay')
      expect(pending(await parts())).toEqual([])
      await undo()
      flushSync()
      expect(await parts()).toEqual(before)
    })
  }

it.each([
  ['accept', 'new'],
  ['reject', 'old'],
] as const)(
  `%s all settles the nested table of a table that was edited, itself too`,
  async (action, word) => {
    const { controller, parts, all } = await open('nested table', ({ bodyXml }) => {
      const [head, tail] = bodyXml.split('</w:tc></w:tr></w:tbl><w:p/>')
      const other = `</w:tc><w:tc>${PLAIN}</w:tc></w:tr></w:tbl>${PLAIN}`
      return { bodyXml: head + other + tail }
    })
    const { state, view } = controller.editor
    const tr = state.tr
    state.doc.descendants((node, pos) => {
      if (node.type.name !== 'docNestedTable') return
      // as its node view commits a cell typed in
      const model = structuredClone(node.attrs.model)
      Object.assign(model.rows[0][1], { paras: ['Text!'], richParas: undefined })
      tr.setNodeMarkup(pos, undefined, { model }).insertText('Outer ', pos + node.nodeSize + 1)
    })
    view.dispatch(tr)
    await all(action)
    const after = await parts()
    expect(pending(after)).toEqual([])
    expect(words(after)).toEqual([word])
    expect(after['word/document.xml']).toMatch(/Text!.*Outer /)
  },
)

it.each([
  ['accept', 'new', 'old'],
  ['reject', 'old', 'new'],
] as const)(
  '%s all beside unsaved edits in the text, a table and a header: Undo, Redo and the save keep them',
  async (action, stays, goes) => {
    const { controller, parts, all, call } = await open(
      'footnote',
      ({ extraParts, extraRels, bodyXml }) => ({
        bodyXml: `${bodyXml}${PLACES['nested table']!.bodyXml}`,
        headerXml: PLACES.header!.headerXml,
        extraParts,
        extraRels,
      }),
    )
    const { editor } = controller
    editor.commands.insertContentAt(1, 'Typed ')
    let cell = 0
    editor.state.doc.descendants(
      (node, pos) => void (node.type.name === 'docTableCell' && (cell = pos)),
    )
    editor.commands.insertContentAt(
      cell + editor.state.doc.nodeAt(cell)!.nodeSize - 2,
      'In the table',
    )
    await call('set_header_footer', { kind: 'header', text: 'Keptnewold\nMine' })
    const edited = await parts()
    await all(action, 'some tracked changes stay in the file')
    const after = await parts()
    expect(pending(after)).toEqual(['word/header1.xml'])
    for (const file of [edited, after]) {
      expect(file['word/document.xml']).toMatch(/Typed .*In the table/)
      expect(file['word/header1.xml']).toContain('Mine')
    }
    const settledParts = after['word/document.xml']! + after['word/footnotes.xml']!
    expect(settledParts.split(stays)).toHaveLength(3)
    expect(settledParts).not.toContain(goes)
    editor.commands.undo()
    flushSync()
    expect(await parts()).toEqual(edited)
    editor.commands.redo()
    flushSync()
    expect(await parts()).toEqual(after)
  },
)

it('a source that cannot be read again: nothing is changed, and one message says so', async () => {
  const { controller, bytes, parts, call } = await open('header', (options) => ({
    ...options,
    bodyXml: PLACES['text box']!.bodyXml,
  }))
  const { internal } = controller.doc!.parsed
  const { originalBytes } = internal
  const before = controller.editor.getJSON()
  internal.originalBytes = new Uint8Array([1, 2, 3])
  controller.setStatus('')
  controller.ribbonActions.onAcceptRevision(true)
  await vi.waitFor(() => expect(controller.status).toMatch(/^Open failed: /), 15_000)
  await expect(call('accept_changes', { all: true })).rejects.toThrow(/nothing was changed/)
  internal.originalBytes = originalBytes
  expect(controller.editor.getJSON()).toEqual(before)
  expect(controller.editor.can().undo()).toBe(false)
  expect(await parts()).toEqual(await partsOf(bytes))
})

it('a place the session has edited keeps its changes and the edit, and is named', async () => {
  const { controller, parts, all, call } = await open('footnote', (options) => ({
    ...options,
    headerXml: PLACES.header!.headerXml,
  }))
  await call('set_header_footer', { kind: 'header', text: 'Keptnewold\nMine' })
  await all('accept', 'some tracked changes stay in the file')
  const after = await parts()
  expect(pending(after)).toEqual(['word/header1.xml'])
  expect(after['word/header1.xml']).toContain('Mine')
  expect(controller.doc!.parsed.changesOutsideBody).toEqual({ header: 2 })
})
