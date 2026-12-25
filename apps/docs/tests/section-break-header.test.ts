// SPDX-License-Identifier: Apache-2.0
/** Headers and footers of the parts a new section break makes, in the app and in the file. */
import { blockNumber } from '@gladoffice/docs-core/ai/block-numbers'
import { flushSync } from 'svelte'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { fixture, value } from './helpers/agent-controller-fixture'
import {
  SIX,
  caret,
  deleteBreak,
  headers,
  insertBreak,
  newBreaks,
  pages,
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

it('a header is not told apart beside a new break yet', async () => {
  const opened = await broken('assistant')
  const before = opened.stores.capture()
  const reply = await opened.adapter.surface.execute({
    runId: 'run',
    call: {
      id: 'link',
      name: 'set_header_footer',
      input: { kind: 'header', section: 0, linkToPrevious: false },
    },
  })
  expect(JSON.stringify(reply)).toContain('between breaks that are saved')
  expect(opened.stores.capture()).toEqual(before)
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
