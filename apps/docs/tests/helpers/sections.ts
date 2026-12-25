// SPDX-License-Identifier: Apache-2.0
/** Section breaks made, moved and deleted in the real controller, and the sections of its file. */
import { parseDocx, readSections, type SectionInfo } from '@gladoffice/docx-engine'
import { closeHistory } from '@tiptap/pm/history'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { flushSync } from 'svelte'
import JSZip from 'jszip'
import { expect } from 'vitest'
import type { fixture } from './agent-controller-fixture'

export type Opened = Awaited<ReturnType<typeof fixture>>
/** six sections with a header each */
export const SIX = '09-sections-orientation.docx'

export function find({ controller: c }: Opened, words: string): number {
  let at = -1
  c.editor.state.doc.forEach((node, pos) => {
    if (at < 0 && node.textContent.startsWith(words)) at = pos
  })
  expect(at, words).toBeGreaterThanOrEqual(0)
  return at
}
export function caret(opened: Opened, words: string, offset = 0) {
  opened.controller.editor.commands.setTextSelection(find(opened, words) + 1 + offset)
  flushSync()
}
export function insertBreak(
  opened: Opened,
  words: string,
  offset = 0,
  type: 'nextPage' | 'continuous' | 'evenPage' | 'oddPage' = 'nextPage',
) {
  caret(opened, words, offset)
  opened.controller.ribbonActions.onInsertSectionBreak(type)
  flushSync()
}
/** the page of the caret's section turned, as the Orientation menu does */
export function turnPage({ controller: c }: Opened, orientation: 'portrait' | 'landscape') {
  const now = c.sections[c.activeSection]!.settings
  const [short, long] = [now.pageWidth, now.pageHeight].sort((a, b) => a - b) as [number, number]
  const wide = orientation === 'landscape'
  const size = { pageWidth: wide ? long : short, pageHeight: wide ? short : long }
  c.ribbonActions.onSection({ ...now, orientation, ...size })
  flushSync()
}
export function turn(
  opened: Opened,
  words: string,
  orientation: 'portrait' | 'landscape' = 'landscape',
) {
  caret(opened, words)
  turnPage(opened, orientation)
}
/** where the new breaks stand */
export function newBreaks({ controller: c }: Opened): number[] {
  const at: number[] = []
  c.editor.state.doc.forEach((node, pos) => {
    if (node.attrs.genXml?.includes('<w:sectPr')) at.push(pos)
  })
  return at
}
export function deleteBreak(opened: Opened, nth = 0) {
  const { editor } = opened.controller
  const from = newBreaks(opened)[nth]!
  // a person's next edit comes later than the half second that Undo joins
  editor.view.dispatch(closeHistory(editor.state.tr))
  editor.commands.deleteRange({ from, to: from + 1 })
  flushSync()
}
export function step({ controller: c }: Opened, way: 'undo' | 'redo') {
  expect(c.editor.commands[way]()).toBe(true)
  flushSync()
}
/** what a drag does: one transaction that takes the block away and puts it elsewhere */
export function move({ controller: { editor } }: Opened, from: number, to: number) {
  const node = editor.state.doc.nodeAt(from)!
  const tr = editor.state.tr.delete(from, from + node.nodeSize)
  editor.view.dispatch(tr.insert(tr.mapping.map(to, -1), node))
  flushSync()
}
/** copies (or cuts) a range, and gives a function that pastes it at a place */
export function copy({ controller: { editor } }: Opened, from: number, to: number, cut: boolean) {
  const { view, state } = editor
  const selection =
    from + 1 === to
      ? NodeSelection.create(state.doc, from)
      : TextSelection.between(state.doc.resolve(from), state.doc.resolve(to))
  view.dispatch(closeHistory(state.tr.setSelection(selection)))
  const html = view.serializeForClipboard(view.state.selection.content()).dom.innerHTML
  if (cut) view.dispatch(view.state.tr.deleteSelection())
  flushSync()
  return async (at: number) => {
    editor.commands.setTextSelection(at)
    const before = editor.state.doc
    view.pasteHTML(html, new Event('paste') as ClipboardEvent)
    await expect.poll(() => editor.state.doc.eq(before)).toBe(false)
    flushSync()
  }
}

/** the saved sections' properties, in order */
export async function sectPrs({ serialize }: Opened): Promise<string[]> {
  const zip = await JSZip.loadAsync((await serialize()).bytes)
  const xml = await zip.file('word/document.xml')!.async('string')
  return xml.match(/<w:sectPr\b.*?<\/w:sectPr>/gs) ?? []
}
const page = ({ settings, startType }: SectionInfo) =>
  (settings.orientation === 'landscape' ? 'L' : 'P') +
  (startType === 'nextPage' ? '' : ` ${startType}`)
/** each section: L or P, and how it starts when not on the next page. The list and the file agree. */
export async function pages({ controller: c, serialize }: Opened): Promise<string[]> {
  const saved = readSections(await parseDocx((await serialize()).bytes)).map(page)
  expect(c.sections.map(page), 'the list').toEqual(saved)
  return saved
}
/** the header each section shows, ^ when it is linked to the one before; the app and the file agree */
export async function headers(
  { controller: c, serialize }: Opened,
  kind: 'header' | 'footer' = 'header',
  variant: 'default' | 'first' | 'even' = 'default',
): Promise<string[]> {
  const parsed = await parseDocx((await serialize()).bytes)
  let last = ''
  const saved = readSections(parsed).map(({ headerRefs, footerRefs }) => {
    const part = (kind === 'header' ? headerRefs : footerRefs)[variant]
    if (part) last = parsed.hfParts?.[part]?.text ?? '?'
    return (part ? '' : '^') + last
  })
  const shown = c.sections.map((_, i) => {
    const text = c.hfResolveAt(i, kind, variant).value?.text ?? ''
    return (c.hfLinkedAt(i, kind, variant) ? '^' : '') + text
  })
  // the first section is linked to nothing
  if (saved[0] === '^') saved[0] = ''
  expect(shown, 'the app').toEqual(saved)
  return saved
}
