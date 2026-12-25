// SPDX-License-Identifier: Apache-2.0
/** Headers and footers of the parts a new section break makes, in the app and in the file. */
import { blockNumber } from '@gladoffice/docs-core/ai/block-numbers'
import { platform } from '@gladoffice/platform'
import { flushSync } from 'svelte'
import JSZip from 'jszip'
import { expect, it, vi } from 'vitest'
import { fixture, value } from './helpers/agent-controller-fixture'
import {
  SIX,
  caret,
  copy,
  deleteBreak,
  find,
  headers,
  insertBreak,
  move,
  newBreaks,
  pages,
  step,
  turn,
  type Opened,
} from './helpers/sections'

/** a new break in the first of the six sections, by either host */
async function broken(host: 'app' | 'assistant') {
  const opened = await fixture(SIX)
  const { controller: c, call } = opened
  caret(opened, 'This title page')
  const { $head } = c.editor.state.selection
  if (host === 'app') c.ribbonActions.onInsertSectionBreak('nextPage')
  else await call('insert_section_break', { afterBlockIndex: $head.index(0) - 1, type: 'nextPage' })
  flushSync()
  expect(c.sections).toHaveLength(7)
  return opened
}
const type = ({ controller: c }: Opened, section: number, text: string) => {
  expect(c.commitHfAt(section, 'header', 'default', { text })).toBe(true)
  flushSync()
}

it.each(['app', 'assistant'] as const)(
  'a header typed before or after the break was made is in both parts and in the file (%s)',
  async (host) => {
    for (const part of [0, 1]) {
      const opened = await broken(host)
      type(opened, part, 'Typed here')
      const saved = await headers(opened)
      expect(saved.slice(0, 2)).toEqual(['Typed here', '^Typed here'])
      expect(saved[2]).toContain('Section 2')
    }
    const opened = await fixture(SIX)
    type(opened, 1, 'Typed before')
    insertBreak(opened, 'A landscape section', 12)
    expect((await headers(opened)).slice(1, 3)).toEqual(['Typed before', '^Typed before'])
  },
)

it('a break in a relinked section brings no old header back', async () => {
  const opened = await fixture(SIX)
  await opened.call('set_header_footer', { kind: 'header', section: 1, linkToPrevious: true })
  const [first] = await headers(opened)
  insertBreak(opened, 'A landscape section', 12)
  expect((await headers(opened)).slice(0, 3)).toEqual([first, `^${first}`, `^${first}`])
  type(opened, 1, 'All three')
  expect((await headers(opened)).slice(0, 3)).toEqual(['All three', '^All three', '^All three'])
})

it('the header typed in a new document stays when the break is deleted', async () => {
  const opened = await fixture()
  insertBreak(opened, 'Beta')
  insertBreak(opened, 'Manual')
  type(opened, 0, 'Typed here')
  opened.controller.commitHfAt(2, 'footer', 'even', { text: 'Below' })
  expect(await headers(opened)).toEqual(['Typed here', '^Typed here', '^Typed here'])
  expect(await headers(opened, 'footer', 'even')).toEqual(['Below', '^Below', '^Below'])
  deleteBreak(opened)
  deleteBreak(opened)
  expect(await headers(opened)).toEqual(['Typed here'])
})

it('an untouched header part keeps its bytes when its section is cut', async () => {
  const opened = await fixture(SIX)
  const parts = async () => {
    const zip = await JSZip.loadAsync((await opened.serialize()).bytes)
    const names = Object.keys(zip.files).filter((name) => /^word\/(header|footer)/.test(name))
    return Promise.all(names.map(async (name) => [name, await zip.file(name)!.async('string')]))
  }
  const before = await parts()
  const shown = await headers(opened)
  insertBreak(opened, 'This title page', 10)
  insertBreak(opened, 'A landscape section', 12)
  expect(await parts()).toEqual(before)
  expect((await headers(opened)).filter((text) => !text.startsWith('^'))).toEqual(
    shown.filter((text) => !text.startsWith('^')),
  )
})

it('a watermark set beside a new break stands in both parts', async () => {
  for (const file of [undefined, SIX]) {
    const opened = await fixture(file)
    insertBreak(opened, file ? 'This title page' : 'Beta')
    opened.controller.ribbonActions.onWatermark('DRAFT')
    flushSync()
    const zip = await JSZip.loadAsync((await opened.serialize()).bytes)
    const xml = await zip.file('word/document.xml')!.async('string')
    const rels = await zip.file('word/_rels/document.xml.rels')!.async('string')
    const [first, second] = xml.match(/<w:sectPr\b.*?<\/w:sectPr>/gs)!
    const id = /<w:headerReference w:type="default" r:id="([^"]+)"/.exec(first!)![1]!
    const relation = rels.match(/<Relationship\b[^>]*>/g)!.find((tag) => tag.includes(`Id="${id}"`))
    const target = /Target="([^"]+)"/.exec(relation!)![1]!
    expect(await zip.file(`word/${target}`)!.async('string')).toContain('DRAFT')
    expect(second).not.toContain('w:type="default"')
  }
})

/** the Header & Footer tab's Link to Previous */
async function link(
  { controller: c }: Opened,
  section: number,
  on: boolean,
  kind: 'header' | 'footer' = 'header',
  variant: 'default' | 'first' | 'even' = 'default',
) {
  vi.spyOn(platform.dialogs, 'confirm').mockResolvedValue(true)
  const { owner } = c.hfResolveAt(section, kind, variant)
  c.setHfEditing({ section, kind, variant, pageIdx: 0, owner })
  c.ribbonActions.onHfAction({ type: 'linkToPrevious', on })
  await expect.poll(() => c.hfLinkedAt(section, kind, variant)).toBe(on)
  c.setHfEditing(null)
  flushSync()
}

it.each([
  ['header', 'default'],
  ['footer', 'default'],
  ['header', 'first'],
  ['footer', 'even'],
] as const)(
  'Link to Previous off after a new break keeps both headers and later typing changes one (%s, %s)',
  async (kind, view) => {
    for (const file of [undefined, SIX]) {
      const opened = await fixture(file)
      const { controller: c } = opened
      expect(c.commitHfAt(0, kind, view, { text: 'Shared' })).toBe(true)
      insertBreak(opened, file ? 'This title page' : 'Beta')
      const shown = async () => (await headers(opened, kind, view)).slice(0, 2)
      expect(await shown()).toEqual(['Shared', '^Shared'])
      await link(opened, 1, false, kind, view)
      expect(await shown()).toEqual(['Shared', 'Shared'])
      c.commitHfAt(1, kind, view, { text: 'After' })
      expect(await shown()).toEqual(['Shared', 'After'])
      c.commitHfAt(0, kind, view, { text: 'Before' })
      expect(await shown()).toEqual(['Before', 'After'])
    }
  },
)

it('Link to Previous off where nothing is written yet leaves the other part empty', async () => {
  const opened = await fixture()
  insertBreak(opened, 'Beta')
  await link(opened, 1, false)
  type(opened, 1, 'After')
  expect(await headers(opened)).toEqual(['', 'After'])
})

it.each(['header', 'footer'] as const)(
  'a %s typed in the first part stays out of the second one, unlinked while both were empty',
  async (kind) => {
    const opened = await fixture()
    insertBreak(opened, 'Beta')
    await link(opened, 1, false, kind)
    const { controller: c } = opened
    expect(c.commitHfAt(0, kind, 'default', { text: 'Only part one' })).toBe(true)
    flushSync()
    expect(await headers(opened, kind)).toEqual(['Only part one', ''])
  },
)

it('Link to Previous on again takes the header of the part before, in one Undo step', async () => {
  const opened = await fixture(SIX)
  insertBreak(opened, 'This title page')
  await link(opened, 1, false)
  type(opened, 0, 'Before')
  type(opened, 1, 'After')
  const apart = await headers(opened)
  await link(opened, 1, true)
  expect(await headers(opened)).toEqual(['Before', '^Before', ...apart.slice(2)])
  step(opened, 'undo')
  expect(await headers(opened)).toEqual(apart)
  step(opened, 'redo')
  expect((await headers(opened)).slice(0, 2)).toEqual(['Before', '^Before'])
})

it('the part before a new break is linked to its previous section and unlinked', async () => {
  const opened = await fixture(SIX)
  const before = await headers(opened)
  insertBreak(opened, 'A landscape section', 12)
  // not told apart: the part after follows, as in Word
  await link(opened, 1, true)
  expect((await headers(opened)).slice(0, 3)).toEqual([before[0], `^${before[0]}`, `^${before[0]}`])
  await link(opened, 2, false)
  type(opened, 2, 'After')
  expect((await headers(opened)).slice(0, 3)).toEqual([before[0], `^${before[0]}`, 'After'])
  await link(opened, 1, false)
  type(opened, 1, 'Between')
  await link(opened, 1, false)
  expect((await headers(opened)).slice(0, 3)).toEqual([before[0], 'Between', 'After'])
  await link(opened, 1, true)
  expect((await headers(opened)).slice(0, 3)).toEqual([before[0], `^${before[0]}`, 'After'])
})

it('a break with its own header takes it along when moved', async () => {
  const opened = await fixture()
  insertBreak(opened, 'Beta')
  await link(opened, 1, false)
  type(opened, 0, 'Before')
  type(opened, 1, 'After')
  move(opened, newBreaks(opened)[0]!, find(opened, 'Manual'))
  expect(await headers(opened)).toEqual(['Before', 'After'])
  const [at] = newBreaks(opened)
  await copy(opened, at!, at! + 1, true)(find(opened, 'Beta') + 1)
  expect(await headers(opened)).toEqual(['Before', 'After'])
  deleteBreak(opened)
  expect(await headers(opened)).toEqual(['After'])
  step(opened, 'undo')
  expect(await headers(opened)).toEqual(['Before', 'After'])
})

it('headers, links and page setup are the same after save and reopen', async () => {
  const opened = await fixture(SIX)
  insertBreak(opened, 'This title page', 0, 'oddPage')
  insertBreak(opened, 'A landscape section', 12, 'continuous')
  turn(opened, 'This title page')
  await link(opened, 1, false)
  type(opened, 0, 'Cover')
  await link(opened, 3, false)
  type(opened, 3, 'Rest')
  const state = async (o: Opened) => [
    await pages(o),
    await headers(o),
    await headers(o, 'footer'),
    await headers(o, 'header', 'first'),
  ]
  const before = await state(opened)
  expect(before[1]!.slice(0, 4)).toEqual(['Cover', expect.any(String), expect.any(String), 'Rest'])
  expect(await state(await fixture((await opened.serialize()).bytes))).toEqual(before)
})

it("Undo of the assistant's deletion brings the break back with its section", async () => {
  const opened = await broken('app')
  const { controller: c, adapter } = opened
  const index = c.editor.state.doc.resolve(newBreaks(opened)[0]!).index(0)
  // the break is the person's, so the run starts after it
  const { surface } = adapter
  value(await surface.endRun({ runId: 'run' }))
  await surface.inspect({})
  value(await surface.beginRun({ runId: 'later', attachmentIds: [] }))
  const blockIndexes = [blockNumber(c.editor.state.doc, index)]
  const input = { ops: [{ op: 'deleteBlocks', target: { blockIndexes } }] }
  value(await surface.execute({ runId: 'later', call: { id: 'x', name: 'apply_ops', input } }))
  flushSync()
  expect(await pages(opened)).toHaveLength(6)
  value(await surface.endRun({ runId: 'later' }))
  expect(value(await surface.undoRun({ runId: 'later' }))).toBe('undone')
  flushSync()
  expect(await pages(opened)).toHaveLength(7)
})
