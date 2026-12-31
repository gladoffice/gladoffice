// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { applyTocPageDisplays } from '@gladoffice/docs-core/editor/toc-refresh'
import {
  applyBlockMeta,
  computeSectionedSlicesF2,
  measureBlocks,
  sectionGeoms,
  type BlockBox,
} from '@gladoffice/docs-core/pagination'
import { buildDocx, NESTED_TABLE_XML } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { notesPart } from './helpers/notes'
import { NS, PICTURE_RELS, pictureRun } from './helpers/sub-editor-pictures'
import { mountPagination } from '../src/renderer/pagination-controller'
import { generateTocFieldXml } from '@gladoffice/docx-engine'
import { strFromU8, unzipSync } from 'fflate'
import { snapshotPreview } from '../src/renderer/pagination-preview-snapshot'
import { noteSeparatorPx } from '@gladoffice/docs-core/line-metrics'
import type { DocsHost } from '../src/web/host'
import { docsOpened, testHost } from './helpers/docs-host'
import { runtimeRoot } from './document-runtime-harness.svelte'
import { currentDocGeneration } from '../src/renderer/file-actions'
import { stopRecoveryBuild } from '../src/renderer/recovery-stop'
import { createDocumentController } from '../src/renderer/document-controller.svelte'
import { twipsToPx } from '../src/renderer/units'
import { SPELLCHECK_KEY } from '../src/renderer/spellcheck-pref'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

async function openWithFootnotes(
  name = '06-with-footnotes.docx',
  bytes: Uint8Array = new Uint8Array(readFileSync(join(__dirname, 'pagination-corpus/docx', name))),
) {
  const opened = runtime({ initialFile: { path: name, name, hash: '', bytes } })
  await docsOpened(opened.controller)
  flushSync()
  return opened
}

/** the footnotes of blocks that all stand on one page */
function onePageNotes(controller: ReturnType<typeof runtime>['controller'], blocks: BlockBox[]) {
  const { top, height } = blocks.at(-1)!
  applyBlockMeta(blocks, controller.blockMetaOf)
  const geoms = [{ contentHeight: 90000, forceBreak: false }]
  const slices = computeSectionedSlicesF2(blocks, geoms, top + height)
  return controller.pageFootnotesOf(blocks, slices)[0]!
}

it('the line of an anchored drawing, which no block stands for, has no footnotes', async () => {
  const { controller } = await openWithFootnotes()
  const { view } = controller.editor
  const pos = view.state.doc.firstChild!.nodeSize
  view.setProps({
    decorations: (state) =>
      DecorationSet.create(state.doc, [
        Decoration.widget(pos, () => Object.assign(document.createElement('p'), { id: 'line' })),
      ]),
  })
  const line = view.dom.querySelector<HTMLElement>('#line')!
  expect(controller.blockMetaOf(undefined, line)).toBeUndefined()
})

it('the pages carry the footnotes whose marks stand in the text now', async () => {
  const { controller } = await openWithFootnotes()
  const { editor } = controller
  const pages = () => {
    const blocks = Array.from(editor.view.dom.children as HTMLCollectionOf<HTMLElement>)
      .filter((el) => el.matches('p, h1, table'))
      .map((el, i) => ({
        el,
        ...(el.dataset.idx ? { docxIndex: Number(el.dataset.idx) } : {}),
        top: i * 30,
        height: 30,
      }))
    return {
      notes: onePageNotes(controller, blocks).map(({ no, text }) => [no, text]),
      bands: blocks.flatMap(
        ({ docxIndex, el }) => controller.blockMetaOf(docxIndex, el)?.footnoteBands ?? [],
      ),
    }
  }
  const read = pages().notes
  expect(read).toHaveLength(20)

  const note = (text: string) => {
    controller.setNotePrompt({ kind: 'footnote' })
    flushSync()
    controller.submitNote(text)
    flushSync()
  }
  // in a paragraph of the file, and in one typed before it
  editor.commands.setTextSelection(3)
  note('In the title')
  editor.commands.setTextSelection(1)
  editor.commands.insertContent([
    { type: 'docParagraph', content: [{ type: 'text', text: 'New' }] },
    { type: 'docParagraph' },
  ])
  editor.commands.setTextSelection(4)
  note('In a new paragraph')
  const renumbered = read.map(([no, text]) => [Number(no) + 2, text])
  expect(pages().notes).toEqual([[1, 'In a new paragraph'], [2, 'In the title'], ...renumbered])
  expect(pages().bands).toHaveLength(22)
  const listed = () => controller.notesInOrder('footnote').map(({ text }) => text)
  expect(listed().slice(0, 2)).toEqual(['In a new paragraph', 'In the title'])

  // the mark of the first note of the file goes with its paragraph
  let second = -1
  editor.state.doc.forEach((node, pos) => {
    if (node.attrs.docxIndex === controller.doc!.parsed.blocks[1]!.docxIndex) second = pos
  })
  editor.commands.setNodeSelection(second)
  editor.commands.deleteSelection()
  flushSync()
  expect(pages().notes.map(([, text]) => text)).not.toContain(read[0]![1])
  expect(pages().bands).toHaveLength(21)
})

it('a footnote in a nested table takes room on the page of its row', async () => {
  const bodyXml = NESTED_TABLE_XML.replace(
    '<w:tr>',
    '<w:tr><w:tc><w:p/></w:tc><w:tc><w:p/></w:tc></w:tr><w:tr>',
  ).replace('<w:t>InnerA</w:t>', '<w:footnoteReference w:id="1"/>')
  const bytes = await buildDocx({ bodyXml, ...notesPart('footnote', [1]) })
  const { controller } = await openWithFootnotes('Nested.docx', bytes)
  const el = controller.editor.view.dom.querySelector('table')!
  el.querySelector('[data-note-ref]')!.getBoundingClientRect = () => new DOMRect(0, 110, 8, 12)
  const blocks: BlockBox[] = [
    { el, top: 0, height: 150, tableRows: [{ height: 100 }, { height: 50 }] },
  ]
  applyBlockMeta(blocks, controller.blockMetaOf)
  const geoms = [{ contentHeight: 140, forceBreak: false }]
  const pages = controller.pageFootnotesOf(blocks, computeSectionedSlicesF2(blocks, geoms, 150))
  expect(pages.map((page) => page.map((n) => n.text))).toEqual([[], ['note 1']])
  expect(blocks[0].height).toBe(150 + pages[1][0].height)
})

it('Print Preview leaves room for the lines and picture of a footnote separator', async () => {
  const notes = notesPart('footnote', [1])
  const separator =
    '<w:footnote w:type="separator" w:id="-1"><w:p><w:pPr><w:spacing w:lineRule="exact" w:line="300" w:after="0"/></w:pPr><w:r><w:separator/><w:br/><w:t>Notes</w:t></w:r></w:p>' +
    `<w:p ${NS}>${pictureRun('Separator', 'rId1')}</w:p></w:footnote>`
  const part = notes.extraParts[0]
  part.xml = part.xml.replace('<w:footnote ', separator + '<w:footnote ')
  notes.extraParts.push({
    path: 'word/_rels/footnotes.xml.rels',
    xml: PICTURE_RELS,
    contentType: 'application/vnd.openxmlformats-package.relationships+xml',
  })
  const bytes = await buildDocx({
    ...notes,
    withImage: true,
    bodyXml:
      '<w:p><w:r><w:t>First</w:t></w:r></w:p><w:p><w:r><w:t>Second</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p>',
  })
  const { controller: vm, serialize } = await openWithFootnotes('Separator.docx', bytes)
  const { parsed } = vm.doc!
  const source = vm.editor.view.dom
  const [first, second] = source.children
  const section = vm.section!
  const room = twipsToPx(section.pageHeight - section.marginTop - section.marginBottom)
  first.getBoundingClientRect = () => new DOMRect(0, 0, 500, room - 130)
  second.getBoundingClientRect = () => new DOMRect(0, room - 130, 500, 30)
  second.querySelector('sup')!.getBoundingClientRect = second.getBoundingClientRect
  const { getClientRects } = Range.prototype
  disposals.push(() => {
    Range.prototype.getClientRects = getClientRects
  })
  Range.prototype.getClientRects = () => [second.getBoundingClientRect()] as unknown as DOMRectList
  const preview = snapshotPreview({
    ...vm.paginationContext,
    source,
    parsed,
    section,
    hf: { header: null, footer: null, ...vm.hfVariants, titlePg: false, evenOddHf: false },
    hfParts: {},
    canvasTop: 0,
    lang: 'en',
    watermark: null,
    onClose: vi.fn(),
    onExportPdf: vi.fn(),
  })
  expect(preview.pageNotes.map((page) => page.map((n) => n.text))).toEqual([[], ['note 1']])
  expect(noteSeparatorPx(parsed, section.docGrid)).toBeCloseTo(20 + 20 + 50 + 160 / 15)
  expect((await serialize()).bytes).toEqual(bytes)
})

it('Print Preview gives the paragraph mark behind a page break the page the canvas gives it', async () => {
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:r><w:t>First</w:t></w:r></w:p>' +
      '<w:p><w:pPr><w:sectPr><w:type w:val="nextPage"/></w:sectPr></w:pPr><w:r><w:br w:type="page"/></w:r></w:p>' +
      '<w:p><w:r><w:t>Last</w:t></w:r></w:p>',
  })
  const { controller: vm } = await openWithFootnotes('Break.docx', bytes)
  const parsed = Object.assign(vm.doc!.parsed, { splitPgBreakAndParaMark: true })
  const source = vm.editor.view.dom
  Array.from(source.children).forEach((el, i) => {
    el.getBoundingClientRect = () => new DOMRect(0, i * 30, 500, 30)
  })
  const { getClientRects } = Range.prototype
  disposals.push(() => {
    Range.prototype.getClientRects = getClientRects
  })
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  const context = vm.paginationContext
  const { slices } = snapshotPreview({
    ...context,
    source,
    parsed,
    section: vm.section!,
    hf: { header: null, footer: null, ...vm.hfVariants, titlePg: false, evenOddHf: false },
    hfParts: {},
    canvasTop: 0,
    lang: 'en',
    watermark: null,
    onClose: vi.fn(),
    onExportPdf: vi.fn(),
  })
  const { sections } = context
  const { blocks, totalHeight } = measureBlocks(source, 0, 1, context.sectionEnds(sections.length))
  const geoms = context.colGeomsFor(sectionGeoms(sections), sections)
  applyBlockMeta(blocks, vm.blockMetaOf)
  expect(slices).toHaveLength(3)
  expect(computeSectionedSlicesF2(blocks, geoms, totalHeight)).toHaveLength(3)
})

it('footnotes are measured again when their font arrives late', async () => {
  const bytes = await buildDocx({
    ...notesPart('footnote', [1]),
    bodyXml: '<w:p><w:r><w:t>Text</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p>',
  })
  let height = 40
  const { getBoundingClientRect } = HTMLElement.prototype
  disposals.push(() => {
    HTMLElement.prototype.getBoundingClientRect = getBoundingClientRect
  })
  HTMLElement.prototype.getBoundingClientRect = function () {
    const inHost = this.parentElement?.style.left === '-99999px'
    return inHost ? new DOMRect(0, 0, 500, height) : getBoundingClientRect.call(this)
  }
  const { controller: vm } = await openWithFootnotes('Late.docx', bytes)
  const el = vm.editor.view.dom.firstElementChild as HTMLElement
  const heights = () =>
    vm.blockMetaOf(Number(el.dataset.idx), el)?.footnoteBands?.map((band) => band.heightPx)
  expect(heights()).toEqual([40])
  height = 60
  vm.paginationContext.setHfMeasureEpoch((epoch) => epoch + 1)
  flushSync()
  expect(heights()).toEqual([60])
})

it.each([false, true])(
  'a save during pagination writes the heading page into the contents (recovery %s)',
  async (recovery) => {
    const bytes = await buildDocx({
      bodyXml:
        generateTocFieldXml([{ level: 1, text: 'Chapter', pageNo: 9 }]).join('') +
        '<w:p><w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:r><w:t>Chapter</w:t></w:r></w:p><w:p/>',
    })
    const { controller, target } = await openWithFootnotes('Contents.docx', bytes)
    const { editor, paginationContext } = controller
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: Object.assign(new EventTarget(), { ready: Promise.resolve() }),
    })
    disposals.unshift(() => Reflect.deleteProperty(document, 'fonts'))
    target.className = 'editor-scroll'
    target.getBoundingClientRect = () => new DOMRect(0, 0, 600, 800)
    const pm = editor.view.dom
    pm.getBoundingClientRect = target.getBoundingClientRect
    Array.from(pm.children).forEach((el, i) => {
      el.getBoundingClientRect = () => new DOMRect(0, paginationContext.canvasTop + i * 30, 500, 30)
    })
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList
    disposals.unshift(() => Reflect.deleteProperty(Range.prototype, 'getClientRects'))
    disposals.unshift(mountPagination({ ...paginationContext, scroller: target }))
    editor.commands.insertContentAt(1, {
      type: 'docParagraph',
      content: [{ type: 'text', text: 'Typed' }],
    })
    const section = controller.section!
    const room = twipsToPx(section.pageHeight - section.marginTop - section.marginBottom)
    Array.from(pm.children).forEach((el, i) => {
      el.getBoundingClientRect = () =>
        new DOMRect(
          0,
          paginationContext.canvasTop + [0, 30, room, room + 30][i],
          500,
          i === 1 ? room - 30 : 30,
        )
    })
    expect(pm.querySelector('.doc-toc-page')?.textContent).toBe('1')
    const xml = strFromU8(
      unzipSync((await controller.serializeDocument({ recovery })).bytes)['word/document.xml']!,
    )
    expect(xml).toContain('Typed')
    expect(pm.querySelector('.doc-toc-page')?.textContent).toBe('2')
    expect(xml).toMatch(/<w:t[^>]*>2<\/w:t>/)
  },
)

it('refreshing a contents page number keeps the measured blocks live for footnotes', async () => {
  const { controller } = await openWithFootnotes()
  const { editor } = controller
  editor.commands.insertContentAt(0, {
    type: 'docProtected',
    attrs: { fieldDisplay: { kind: 'tocLine', left: 'Chapter', right: '1' } },
  })
  const blocks = Array.from(editor.view.dom.children as HTMLCollectionOf<HTMLElement>, (el, i) => ({
    el,
    top: i * 30,
    height: 30,
  }))
  const tr = editor.state.tr
  applyTocPageDisplays(tr, new Map([[0, 1]]), () => '2')
  editor.view.dispatch(tr)
  expect(onePageNotes(controller, blocks)).toHaveLength(20)
  expect(blocks[0].el.querySelector('.doc-toc-page')!.textContent).toBe('2')
})

it('typing keeps the footnote reservation of an unchanged paragraph', async () => {
  const { controller } = await openWithFootnotes()
  const { editor } = controller
  const p = editor.view.dom.querySelector<HTMLElement>('p:has(.doc-note-ref)')!
  const meta = () => controller.blockMetaOf(Number(p.dataset.idx), p)
  const before = meta()
  expect(before!.footnoteExtraPx).toBeGreaterThan(0)
  editor.commands.insertContentAt(1, 'typed')
  flushSync()
  expect(meta()).toBe(before)
})

it('what the file says of a block is read once, and anew when the document goes on from another source', async () => {
  const { controller } = await openWithFootnotes()
  const doc = controller.doc!
  const { parsed } = doc
  const block = parsed.blocks.find(
    (b) => b.type === 'paragraph' && !b.runs?.some((r) => r.noteRef),
  )!
  const metaOf = () => controller.blockMetaOf(block.docxIndex!)
  const goesOnFrom = (blocks: typeof parsed.blocks, styles = parsed.styles) => {
    controller.fileCtxRef.current.setDoc({ ...doc, parsed: { ...parsed, blocks, styles } })
    flushSync()
  }
  const apart = { ...block, styleId: 'Apart', format: { ...block.format, keepLines: true } }
  const blocks = parsed.blocks.map((b) => (b === block ? apart : b))
  goesOnFrom(blocks)
  expect(metaOf()).toMatchObject({ keepLines: true })
  expect(metaOf()!.keepNext).toBeUndefined()
  expect(metaOf()).toBe(metaOf())
  controller.editor.commands.insertContentAt(1, 'typed')
  flushSync()
  expect(metaOf()).toMatchObject({ keepLines: true })
  const style = { ...[...parsed.styles.values()][0]!, styleId: 'Apart' }
  const styles = new Map(parsed.styles).set('Apart', { ...style, display: { keepNext: true } })
  goesOnFrom(blocks, styles)
  expect(metaOf()).toMatchObject({ keepLines: true, keepNext: true })
  goesOnFrom(parsed.blocks)
  expect(metaOf()?.keepLines).toBeUndefined()
})

it.each(['footnote', 'endnote'] as const)(
  'a %s leaves the foot of the page with its mark, and comes back with it',
  async (kind) => {
    const { controller } = await openWithFootnotes()
    const { editor } = controller
    // what the page draws: the endnotes' items follow the text by themselves
    const drawn = () =>
      (kind === 'endnote' ? controller.endnoteItems : controller.notesInOrder(kind)).map(
        ({ text }) => text,
      )
    const read = drawn()
    editor.commands.setTextSelection(3)
    controller.setNotePrompt({ kind })
    flushSync()
    controller.submitNote('New note')
    flushSync()
    expect(drawn()).toEqual(['New note', ...read])
    const { from } = editor.state.selection
    editor.view.dispatch(closeHistory(editor.state.tr.delete(from - 1, from)))
    flushSync()
    expect(drawn()).toEqual(read)
    editor.commands.undo()
    flushSync()
    expect(drawn()).toEqual(['New note', ...read])
    // a second one before it, whose mark is then moved behind the first's
    editor.commands.setTextSelection(1)
    controller.setNotePrompt({ kind })
    flushSync()
    controller.submitNote('Moved')
    flushSync()
    expect(drawn().slice(0, 2)).toEqual(['Moved', 'New note'])
    const mark = editor.state.doc.nodeAt(1)!
    expect(mark.type.name).toBe('docNoteRef')
    editor.view.dispatch(editor.state.tr.delete(1, 2).insert(4, mark))
    flushSync()
    expect(drawn().slice(0, 2)).toEqual(['New note', 'Moved'])
  },
)

it('passes inherited corpus footnote spacing from the opened document to page notes', async () => {
  const { controller } = await openWithFootnotes()
  const paragraph = controller.doc!.parsed.blocks.find((b) => b.runs?.some((r) => r.noteRef))!
  const [note] = onePageNotes(controller, [{ docxIndex: paragraph.docxIndex!, top: 0, height: 30 }])
  expect(note.spaceAfterPx).toBeCloseTo((8 * 96) / 72)
  expect(note.lineHeightPx).toBeGreaterThan(20)
})

;(globalThis as { CSS?: unknown }).CSS ??= { escape: (value: string) => value }

const disposals: (() => void)[] = []
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose()
  vi.restoreAllMocks()
})

function runtime(overrides: Partial<DocsHost> = {}) {
  const api = testHost(overrides)
  const target = document.body.appendChild(document.createElement('div'))
  let controller!: ReturnType<typeof createDocumentController>
  const dispose = runtimeRoot(() => {
    controller = createDocumentController({
      host: api,
      lang: () => 'en',
      root: () => target,
    })
    controller.editor.unmount()
    controller.editor.mount(target)
  })
  disposals.push(() => {
    dispose()
    target.remove()
  })
  flushSync()
  return { api, controller, target, serialize: () => controller.serializeDocument(), dispose }
}

it('Whole Page rounds down to fit and returns after reading mode', async () => {
  const { controller, target } = runtime()
  await docsOpened(controller)
  const pane = target.appendChild(document.createElement('div'))
  pane.className = 'editor-scroll'
  Object.defineProperties(pane, {
    clientWidth: { value: 1000 },
    clientHeight: { value: 48 + Math.floor(twipsToPx(controller.section!.pageHeight) * 0.509) },
  })
  flushSync(() => controller.zoomFit('page'))
  expect(controller.zoom).toBe(50)
  flushSync(() => controller.setReadMode(true))
  expect(controller.zoom).toBe(100)
  flushSync(() => controller.setReadMode(false))
  expect(controller.zoom).toBe(50)
})

it('Docs browser spelling preserves immediate selection and keyboard input after enabling', async () => {
  localStorage.setItem(SPELLCHECK_KEY, '0')
  const { controller } = runtime()
  try {
    await docsOpened(controller)
    controller.editor.setOptions({
      editorProps: {
        ...controller.editor.options.editorProps,
        handleScrollToSelection: () => true,
      },
    })
    controller.editor.commands.insertContent('First word')
    controller.editor.commands.setTextSelection({ from: 1, to: 6 })
    controller.editor.view.focus()
    controller.setSpellcheck(true)
    flushSync()
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    expect(controller.editor.view.dom.getAttribute('spellcheck')).toBe('true')
    expect(document.getSelection()!.toString()).toBe('First')
    for (const type of ['keydown', 'keypress']) {
      const key = new KeyboardEvent(type, {
        key: 'q',
        code: 'KeyQ',
        bubbles: true,
        cancelable: true,
      })
      controller.editor.view.dom.dispatchEvent(key)
      expect(key.defaultPrevented, type).toBe(false)
    }
    const text = controller.editor.view.dom.querySelector('p')!.firstChild!
    document.getSelection()!.collapse(text, 2)
    document.dispatchEvent(new Event('selectionchange'))
    expect(controller.editor.state.selection.from).toBe(3)
    expect(controller.editor.getText()).toBe('First word')
  } finally {
    controller.setSpellcheck(false)
    flushSync()
    localStorage.removeItem(SPELLCHECK_KEY)
  }
})

it('Docs rune controller opens a blank document and serializes undoable edits', async () => {
  const { controller, serialize } = runtime()
  await docsOpened(controller)
  flushSync()
  const before = await serialize()
  expect(before.bytes[0]).toBe(0x50)
  controller.editor.commands.insertContent('Document runtime edit')
  flushSync()
  expect(controller.hasUnsavedChanges).toBe(true)
  const edited = await serialize()
  expect(edited.bytes).not.toEqual(before.bytes)
  expect(controller.hasUnsavedChanges).toBe(true)
  controller.editor.commands.undo()
  expect(controller.editor.getText()).not.toContain('Document runtime edit')
})

it('Docs rune controller keeps file capabilities isolated between editors', async () => {
  const first = runtime()
  const second = runtime()
  await docsOpened(first.controller)
  await docsOpened(second.controller)
  first.controller.editor.commands.insertContent('First editor')
  second.controller.editor.commands.insertContent('Second editor')
  expect(first.controller.editor.getText()).toContain('First editor')
  expect(second.controller.editor.getText()).toContain('Second editor')
  expect(first.controller.editor.getText()).not.toContain('Second editor')
})

it('Docs rune controller does not hydrate a disposed editor after the boot settles', async () => {
  const instance = runtime()
  instance.dispose()
  await new Promise((done) => setTimeout(done, 20))
  expect((instance.controller.editor as Editor).isDestroyed).toBe(true)
  expect(instance.controller.doc).toBeNull()
})

it("a save that keeps the file's name leaves the document state as it is", async () => {
  const id = 'current-file'
  const name = 'Current.docx'
  const { controller, serialize } = runtime({
    initialFile: {
      path: id,
      hash: id,
      name,
      bytes: new Uint8Array(
        readFileSync(join(__dirname, '../../../fixtures/docs/01-styles-headings.docx')),
      ),
    },
  })
  await docsOpened(controller)
  expect(controller.doc?.fileName).toBe(name)
  controller.editor.commands.insertContent('Saved text')
  flushSync()
  expect(controller.hasUnsavedChanges).toBe(true)
  const saved = await serialize()
  const before = controller.doc
  expect(controller.adoptSavedFile({ ...saved, id, name }, { receipt: saved.receipt })).toBe(true)
  flushSync()
  expect(controller.doc).toBe(before)
  expect(controller.hasUnsavedChanges).toBe(false)
})

it('a save that renames the file updates the document state', async () => {
  const { controller, serialize } = runtime()
  await docsOpened(controller)
  const before = controller.doc
  const saved = await serialize()
  const name = 'Renamed.docx'
  expect(
    controller.adoptSavedFile({ ...saved, id: 'renamed-file', name }, { receipt: saved.receipt }),
  ).toBe(true)
  flushSync()
  expect(controller.doc).not.toBe(before)
  expect(controller.doc?.fileName).toBe(name)
  expect(controller.fieldValue('FILENAME')).toBe(name)
})

it('Docs saved adoption preserves undo and accumulated OOXML patches across repeated saves', async () => {
  const { controller, serialize } = runtime()
  await docsOpened(controller)
  flushSync()
  controller.editor.commands.insertContent('Saved body')
  expect(controller.sections.length, controller.status).toBe(1)
  controller.commitHfAt(0, 'header', 'default', { text: 'Saved header' })
  expect(controller.shownHeader?.text).toBe('Saved header')
  controller.ribbonActions.onSection({ ...controller.section!, marginLeft: 2200 })
  controller.upsertStyleDef({
    styleId: 'RuntimeSavedStyle',
    name: 'Runtime Saved Style',
    type: 'paragraph',
    rPr: { bold: true },
  })
  flushSync()
  const saved = await serialize()
  const before = controller.editor.state.doc
  expect(
    controller.adoptSavedFile(
      { ...saved, id: 'saved-file', name: 'Renamed.docx' },
      { receipt: saved.receipt },
    ),
  ).toBe(true)
  flushSync()
  expect(controller.editor.state.doc).toBe(before)
  expect(controller.hasUnsavedChanges).toBe(false)
  expect(controller.fieldValue('FILENAME')).toBe('Renamed.docx')
  controller.editor.commands.insertContent(' later')
  flushSync()
  expect(controller.hasUnsavedChanges).toBe(true)
  controller.editor.commands.undo()
  flushSync()
  expect(controller.hasUnsavedChanges).toBe(false)
  const again = await serialize()
  const { parseDocx, readSectionSettings } = await import('@gladoffice/docx-engine')
  const parsed = await parseDocx(again.bytes)
  expect(parsed.headerText).toBe('Saved header')
  expect(readSectionSettings(parsed).marginLeft).toBe(2200)
  expect(parsed.styles.has('RuntimeSavedStyle')).toBe(true)
  expect(
    controller.adoptSavedFile(
      { ...again, id: 'saved-file', name: 'Renamed.docx' },
      { receipt: again.receipt },
    ),
  ).toBe(true)
})

it('Docs saved adoption keeps edits made during persistence dirty', async () => {
  const { controller, serialize } = runtime()
  await docsOpened(controller)
  controller.editor.commands.insertContent('First version')
  flushSync()
  const saved = await serialize()
  controller.editor.commands.insertContent(' newer')
  flushSync()
  expect(
    controller.adoptSavedFile(
      { ...saved, id: 'saved-file', name: 'Saved.docx' },
      { clean: false, receipt: saved.receipt },
    ),
  ).toBe(true)
  expect(controller.doc?.fileName).toBe('Saved.docx')
  expect(controller.hasUnsavedChanges).toBe(true)
})

// docs/spec/shell.md, Save state (Captures): the bytes and the clean snapshot are one state
it('a text box typed in while the first save loads its code is in the bytes or stays unsaved', async () => {
  const { Editor } = await import('@tiptap/core')
  const { default: StarterKit } = await import('@tiptap/starter-kit')
  const { setActiveSubEditor, notifySubEditorState } =
    await import('@gladoffice/docs-core/editor/active-editor')
  const { controller, target, serialize } = runtime()
  await docsOpened(controller)
  const host = target.appendChild(document.createElement('div'))
  const box = new Editor({
    element: host,
    extensions: [StarterKit],
    onTransaction: ({ transaction }) => notifySubEditorState(transaction.docChanged),
  })
  setActiveSubEditor(box)
  box.commands.insertContent('First')
  flushSync()
  // the text box's commit, as protected-editing.ts does it; the user types on after the first
  let typed = false
  const commit = () => {
    const text = box.getText()
    if (controller.editor.getText() !== text)
      controller.editor.commands.setContent(`<p>${text}</p>`)
    if (typed) return
    typed = true
    box.commands.insertContent(' later')
  }
  window.addEventListener('ai-docs-commit-tables', commit)
  try {
    const saved = await serialize()
    const { parseDocx } = await import('@gladoffice/docx-engine')
    const text = (await parseDocx(saved.bytes)).blocks
      .flatMap((block) => block.runs?.map((run) => run.text) ?? [])
      .join('')
    expect(controller.adoptSavedFile({ ...saved, id: 'f', name: 'F.docx' }, saved)).toBe(true)
    flushSync()
    if (!text.includes('First later')) expect(controller.hasUnsavedChanges).toBe(true)
    expect(text).toContain('First later')
  } finally {
    window.removeEventListener('ai-docs-commit-tables', commit)
    setActiveSubEditor(null)
    box.destroy()
  }
})

it('Docs saved adoption rejects another document and disposed responses', async () => {
  const { controller, serialize, dispose } = runtime()
  await docsOpened(controller)
  const saved = await serialize()
  await controller.resetFile()
  flushSync()
  expect(
    controller.adoptSavedFile(
      { ...saved, id: 'wrong-file', name: 'Wrong.docx' },
      { receipt: saved.receipt },
    ),
  ).toBe(false)
  expect(controller.doc?.fileName).not.toBe('Wrong.docx')
  const next = await serialize()
  dispose()
  expect(
    controller.adoptSavedFile(
      { ...next, id: 'closed-file', name: 'Closed.docx' },
      { receipt: next.receipt },
    ),
  ).toBe(false)
})

it('Docs prepared import installs enriched content before its clean baseline', async () => {
  const { controller } = runtime()
  await docsOpened(controller)
  const { importMarkdownFile, exportMarkdownFile } = await import('../src/renderer/markdown-files')
  const result = await importMarkdownFile(
    new TextEncoder().encode('# Prepared\n\n```ts\nconst value = 1\n```\n'),
  )
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error('The Markdown fixture did not import')
  expect(
    await controller.initializeDocument({
      file: { id: 'prepared.md', name: 'Prepared.md' },
      docxBytes: result.docxBytes,
      parsed: result.parsed,
      document: result.document,
    }),
  ).toBe(true)
  flushSync()
  expect(controller.doc?.fileName).toBe('Prepared.md')
  expect(controller.editor.getText()).toContain('Prepared')
  expect(controller.hasUnsavedChanges).toBe(false)
  expect(controller.editor.can().undo()).toBe(false)
  const exported = await exportMarkdownFile(controller.editor.getJSON(), result.source)
  expect(exported.ok, JSON.stringify(exported.diagnostics)).toBe(true)
  controller.editor.commands.insertContent('Changed ')
  flushSync()
  expect(controller.hasUnsavedChanges).toBe(true)
})

it('Docs prepared import cannot replace a disposed controller', async () => {
  const { controller, dispose } = runtime()
  await docsOpened(controller)
  const { buildBlankDocx, parseDocx } = await import('@gladoffice/docx-engine')
  const docxBytes = await buildBlankDocx()
  const parsed = await parseDocx(docxBytes)
  dispose()
  expect(
    await controller.initializeDocument({
      file: { id: 'closed.md', name: 'Closed.md' },
      docxBytes,
      parsed,
    }),
  ).toBe(false)
})

it('Docs prepared import respects an invalidated host request before replacement', async () => {
  const { controller } = runtime()
  await docsOpened(controller)
  const original = controller.doc?.parsed
  const { buildBlankDocx, parseDocx } = await import('@gladoffice/docx-engine')
  const docxBytes = await buildBlankDocx()
  const parsed = await parseDocx(docxBytes)
  expect(
    await controller.initializeDocument({
      file: { id: 'stale.md', name: 'Stale.md' },
      docxBytes,
      parsed,
      isCurrent: () => false,
    }),
  ).toBe(false)
  expect(controller.doc?.parsed).toBe(original)
})

it('Docs opaque save receipts acknowledge Markdown bytes and preserve later edits', async () => {
  const { controller } = runtime()
  await docsOpened(controller)
  controller.editor.commands.insertContent('Saved Markdown')
  const receipt = controller.captureSaveReceipt()!
  controller.editor.commands.insertContent(' newer edit')
  const saved = {
    id: 'source.md',
    name: 'Renamed.md',
    bytes: new TextEncoder().encode('Saved Markdown'),
  }
  expect(controller.adoptSavedFile(saved, { receipt, clean: false })).toBe(true)
  flushSync()
  expect(controller.hasUnsavedChanges).toBe(true)
  expect(controller.fieldValue('FILENAME')).toBe('Renamed.md')
  controller.editor.commands.undo()
  flushSync()
  expect(controller.editor.getText()).toBe('Saved Markdown')
  expect(controller.hasUnsavedChanges).toBe(false)
  expect(controller.adoptSavedFile(saved, { receipt })).toBe(false)
})

it('Docs prepared import wins over the blank bootstrap', async () => {
  const { buildBlankDocx, parseDocx } = await import('@gladoffice/docx-engine')
  const docxBytes = await buildBlankDocx()
  const parsed = await parseDocx(docxBytes)
  const { controller } = runtime()
  expect(
    await controller.initializeDocument({
      file: { id: 'prepared', name: 'Prepared.docx' },
      docxBytes,
      parsed,
      document: {
        type: 'doc',
        content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Prepared wins' }] }],
      },
    }),
  ).toBe(true)
  await new Promise((done) => setTimeout(done, 50))
  flushSync()
  expect(controller.doc?.parsed).toBe(parsed)
  expect(controller.editor.getText()).toBe('Prepared wins')
})

it('Docs scoped replacement generations stay with their editor', async () => {
  const first = runtime()
  const second = runtime()
  await docsOpened(first.controller)
  await docsOpened(second.controller)
  const firstGeneration = currentDocGeneration(first.controller.editor)
  const secondGeneration = currentDocGeneration(second.controller.editor)
  await first.controller.resetFile()
  expect(currentDocGeneration(first.controller.editor)).toBeGreaterThan(firstGeneration)
  expect(currentDocGeneration(second.controller.editor)).toBe(secondGeneration)
})

it('Docs external links open without an opener or referrer', async () => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  const { controller } = runtime()
  await docsOpened(controller)
  controller.openLink('https://example.com/page')
  expect(open).toHaveBeenCalledWith('https://example.com/page', '_blank', 'noopener,noreferrer')
})

it('a Save stops the recovery copy being captured', async () => {
  const workers: { request?: unknown; terminated: boolean }[] = []
  // a save worker that loads and then holds every build, as a large document's does
  class HeldWorker {
    onmessage: ((event: MessageEvent) => void) | null = null
    onerror: ((event: ErrorEvent) => void) | null = null
    readonly own: { request?: unknown; terminated: boolean } = { terminated: false }
    constructor() {
      workers.push(this.own)
      queueMicrotask(() => this.onmessage?.({ data: { ready: true } } as MessageEvent))
    }
    postMessage(data: { request: unknown }) {
      this.own.request = data.request
    }
    terminate() {
      this.own.terminated = true
    }
  }
  const { controller } = runtime()
  // opened first: a new document is made in the parse worker, which would be held too
  await docsOpened(controller)
  vi.stubGlobal('Worker', HeldWorker)
  try {
    controller.editor.commands.insertContent('Recovery copy')
    flushSync()
    const recovery = controller.serializeDocument({ recovery: true })
    await vi.waitFor(() => expect(workers[0]?.request).toBeDefined())
    stopRecoveryBuild()
    await expect(recovery).rejects.toMatchObject({ name: 'AbortError' })
    expect(workers[0]!.terminated).toBe(true)
  } finally {
    vi.unstubAllGlobals()
  }
})
