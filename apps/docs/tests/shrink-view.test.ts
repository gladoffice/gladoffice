// SPDX-License-Identifier: Apache-2.0
// The measure → decorate loop the CJK punctuation and justify shrink extensions share
// (packages/docs-core/src/editor/shrink-view.ts): the decide rules have their own tests
// (cjk-punct-shrink.test.ts, justify-shrink.test.ts); these pin the plugin's lifecycle.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor, type JSONContent } from '@tiptap/core'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { PluginKey } from '@tiptap/pm/state'
import { setBodyFieldResults } from '@gladoffice/docs-core/editor/layout-field-decos'
import { DEFAULT_SECTION } from '@gladoffice/docx-engine'
import { setPageGaps } from '@gladoffice/docs-core/editor/pagination-gaps'
import { snapshotPreview } from '../src/renderer/pagination-preview-snapshot'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  DOC_CSS_COMMITTED_EVENT,
  cjkPunctShrinkPluginKey,
} from '@gladoffice/docs-core/editor/cjk-punct-shrink'
import { justifyShrinkPluginKey } from '@gladoffice/docs-core/editor/justify-shrink'
import { PHASED_CONTENT_SETTLED_EVENT } from '@gladoffice/docs-core/phased-content'

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) if (!editor.isDestroyed) editor.destroy()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function editorWith(text: string, ...before: JSONContent[]) {
  const content = [...before, { type: 'text', text }]
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', attrs: { align: 'justify' }, content }],
    },
  })
  editors.push(editor)
  return editor
}

const cases: Array<{
  name: string
  key: PluginKey<DecorationSet>
  storage: 'cjkPunctShrink' | 'justifyShrink'
  text: string
}> = [
  {
    name: 'CJK punctuation',
    key: cjkPunctShrinkPluginKey,
    storage: 'cjkPunctShrink',
    text: '日本語の文章、句読点。「括弧」も。',
  },
  {
    name: 'justify',
    key: justifyShrinkPluginKey,
    storage: 'justifyShrink',
    text: 'un paragraphe justifié avec des espaces',
  },
]

const decorations = () => [
  Decoration.inline(1, 3, { class: 'probe', style: 'color:red' }),
  Decoration.inline(4, 6, { class: 'probe', style: 'color:red' }),
]

describe.each(cases)('$name shrink view', ({ key, storage, text }) => {
  it('clears its decorations while switched off, without an undo step', () => {
    const editor = editorWith(text)
    editor.view.dispatch(editor.state.tr.setMeta(key, decorations()).setMeta('addToHistory', false))
    expect(key.getState(editor.state)).toBe(DecorationSet.empty)
    expect(editor.can().undo()).toBe(false)
  })

  it("keeps the meta array intact for 'transaction' listeners", () => {
    const editor = editorWith(text)
    ;(editor.storage[storage] as { enabled: boolean }).enabled = true
    const seen: unknown[] = []
    editor.on('transaction', ({ transaction }) => {
      const meta = transaction.getMeta(key) as unknown[] | undefined
      if (meta) seen.push(...meta)
    })
    const decos = decorations()
    editor.view.dispatch(editor.state.tr.setMeta(key, decos).setMeta('addToHistory', false))
    expect(seen.every((d) => d !== null)).toBe(true)
    expect(decos.every((d) => d !== null)).toBe(true)
  })

  it('retries an unmeasurable layout ten frames at most, keeping its decorations meanwhile', () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
    vi.stubGlobal('cancelAnimationFrame', () => {})
    const editor = editorWith(text)
    ;(editor.storage[storage] as { enabled: boolean }).enabled = true
    editor.view.dispatch(editor.state.tr.setMeta(key, decorations()).setMeta('addToHistory', false))
    // jsdom lays nothing out: every paragraph measures as not ready
    let ran = 0
    while (frames.length > 0 && ran < 50) {
      frames.shift()!(0)
      ran++
    }
    expect(ran).toBe(10)
    expect(key.getState(editor.state)!.find()).toHaveLength(2)
  })

  it('stops listening for fonts, the document stylesheet and phased content when destroyed', () => {
    const removed = vi.spyOn(document, 'removeEventListener')
    const editor = editorWith(text)
    editor.destroy()
    const events = removed.mock.calls.map(([type]) => type)
    expect(events.filter((type) => type === DOC_CSS_COMMITTED_EVENT).length).toBeGreaterThanOrEqual(
      2,
    )
    expect(
      events.filter((type) => type === PHASED_CONTENT_SETTLED_EVENT).length,
    ).toBeGreaterThanOrEqual(2)
  })
})

function layout(editor: Editor, length: number, vertical: boolean) {
  const [width, height] = vertical ? [24, length] : [length, 24]
  const p = editor.view.dom.querySelector('p')!
  if (vertical) {
    p.classList.add('doc-vert-block')
    p.style.writingMode = 'vertical-rl'
  }
  Object.defineProperties(p, {
    offsetWidth: { value: width },
    clientWidth: { value: width },
    clientHeight: { value: height },
  })
  p.getBoundingClientRect = () => new DOMRect(0, 0, width, height)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText(ch: string) {
      return { width: ch === ' ' ? 4 : / 11px /.test((this as { font: string }).font) ? 11 : 10 }
    },
  } as unknown as CanvasRenderingContext2D)
  return p
}

it('vertical justification pulls a word down the line and keeps it there', () => {
  const editor = editorWith('a b c')
  const p = layout(editor, 37, true)
  const original = Range.prototype.getClientRects
  Range.prototype.getClientRects = function () {
    const index = 'abc'.indexOf(this.toString())
    const pulled = p.querySelector('.doc-jshrink')
    const rect =
      !pulled && index === 2
        ? new DOMRect(0, 0, 12, 10)
        : new DOMRect(12, index * (pulled ? 13.5 : 27), 12, 10)
    return [rect] as unknown as DOMRectList
  }
  try {
    editor.storage.justifyShrink.enabled = true
    document.dispatchEvent(new Event(DOC_CSS_COMMITTED_EVENT))
    expect(
      Array.from(p.querySelectorAll<HTMLElement>('.doc-jshrink'), (s) => s.style.wordSpacing),
    ).toEqual(['-0.75px', '-0.75px'])
  } finally {
    Range.prototype.getClientRects = original
  }
})

it('the printed lines do not depend on when the fonts came', () => {
  const original = Range.prototype.getClientRects
  /** The spaces shrunk in the printed "a b c", whose words are `width` wide once their font is in. */
  const printed = (width: number, before?: { width: number; gap: boolean }) => {
    const editor = editorWith('a b c')
    const p = layout(editor, 37, false)
    let word = before?.width ?? width
    // greedy lines, as a browser breaks them: at the page gap, and where "c" has no room
    Range.prototype.getClientRects = function () {
      const i = 'abc'.indexOf(this.toString())
      const shrunk = p.querySelector<HTMLElement>('.doc-jshrink')?.style.wordSpacing
      const space = 4 + parseFloat(shrunk ?? '0')
      const first = p.querySelector('.page-gap-inline') ? 1 : 3 * word + 2 * space <= 37 ? 3 : 2
      const at = i < first ? i : i - first
      // a full line is justified to its 37 px
      const left = first === 2 && i === 1 ? 37 - word : at * (word + space)
      return [new DOMRect(left, i < first ? 0 : 14, word, 12)] as unknown as DOMRectList
    }
    const metrics = { marginTop: 96, marginBottom: 96, marginLeft: 90, marginRight: 90 }
    if (before?.gap) setPageGaps(editor.view, [{ pos: 3, metrics }])
    editor.storage.justifyShrink.enabled = true
    document.dispatchEvent(new Event(DOC_CSS_COMMITTED_EVENT))
    word = width
    document.dispatchEvent(new Event(DOC_CSS_COMMITTED_EVENT))
    const { html } = snapshotPreview({
      source: editor.view.dom,
      clearPageGaps: () => setPageGaps(editor.view, []),
      section: DEFAULT_SECTION,
      canvasTop: 0,
      sections: [],
      sectionEnds: () => new Set(),
      parsed: { styles: new Map(), blocks: [] },
      hfParts: {},
      colMode: 'none',
      hf: {
        header: null,
        footer: null,
        headerFirst: null,
        footerFirst: null,
        headerEven: null,
        footerEven: null,
        titlePg: false,
        evenOddHf: false,
      },
      watermark: null,
      lang: 'en',
      onClose() {},
      onExportPdf() {},
    })
    editor.destroy()
    return html.match(/doc-jshrink/g)?.length ?? 0
  }
  try {
    // "c" is pulled up at 10 px and not at 10.4
    expect([printed(10), printed(10.4)]).toEqual([2, 0])
    // the stand-in's shrunk spaces would still hold "c" on the line
    expect.soft(printed(10.4, { width: 10.33, gap: false })).toBe(0)
    // a page gap set by the stand-in's lines would keep "c" off it
    expect.soft(printed(10, { width: 10.4, gap: true })).toBe(2)
  } finally {
    Range.prototype.getClientRects = original
  }
})

function hangingStop(editor: Editor, vertical: boolean, drawn = () => new DOMRect(0, 0, 40, 24)) {
  const p = layout(editor, 40, vertical)
  const box = (at: number, length: number, line = 0) =>
    vertical ? new DOMRect(12 - line, at, 12, length) : new DOMRect(at, line, length, 12)
  for (const atom of p.querySelectorAll('sup, img')) atom.getBoundingClientRect = () => box(0, 20)
  for (const field of p.querySelectorAll('.doc-ref-field'))
    field.getBoundingClientRect = () => (vertical ? box(12, 8) : drawn())
  const original = Range.prototype.getBoundingClientRect
  Range.prototype.getBoundingClientRect = function () {
    const ch = this.toString()
    if (ch === '\t') return box(0, 12)
    return ch === '文' ? box(20, 10) : box(ch === '字' ? 0 : 10, 10, 12)
  }
  try {
    editor.storage.cjkPunctShrink.hangPunct = true
    document.dispatchEvent(new Event(DOC_CSS_COMMITTED_EVENT))
    return p.querySelector('.doc-cjkshrink')?.textContent
  } finally {
    Range.prototype.getBoundingClientRect = original
  }
}

it('a stop hung before a space and a digit stays hung, with its own width behind it', () => {
  const editor = editorWith('文文文字。 3')
  const p = layout(editor, 45, false)
  const original = Range.prototype.getBoundingClientRect
  Range.prototype.getBoundingClientRect = function () {
    const hung = p.querySelector('.doc-cjkhang')
    const at = editor.view.posAtDOM(this.startContainer, this.startOffset) - 1
    if (at < 3) return new DOMRect(at * (hung ? 10 : 15), 0, hung ? 10 : 15, 12)
    if (hung)
      return at < 6
        ? new DOMRect([30, 45, 45][at - 3], 0, [15, 0, 4][at - 3], 12)
        : new DOMRect(0, 12, 10, 12)
    return new DOMRect((at - 3) * 10, 12, 10, 12)
  }
  try {
    editor.storage.cjkPunctShrink.hangPunct = true
    document.dispatchEvent(new Event(DOC_CSS_COMMITTED_EVENT))
    const stop = p.querySelector<HTMLElement>('.doc-cjkhang')
    expect(stop?.textContent).toBe('。')
    expect(stop?.style.getPropertyValue('--doc-stop-width')).toBe('10px')
  } finally {
    Range.prototype.getBoundingClientRect = original
  }
})

it('a stop whose line has no room for the character before it keeps its width in the next line', () => {
  const editor = editorWith('文文文字。3')
  const p = layout(editor, 45, false)
  const original = Range.prototype.getBoundingClientRect
  Range.prototype.getBoundingClientRect = function () {
    const at = editor.view.posAtDOM(this.startContainer, this.startOffset) - 1
    return at < 3 ? new DOMRect(at * 15, 0, 15, 12) : new DOMRect((at - 3) * 10, 12, 10, 12)
  }
  try {
    editor.storage.cjkPunctShrink.hangPunct = true
    document.dispatchEvent(new Event(DOC_CSS_COMMITTED_EVENT))
    expect(p.querySelector('.doc-cjkhang')).toBeNull()
  } finally {
    Range.prototype.getBoundingClientRect = original
  }
})

it.each(['size of a character style', 'spacing of a character style', 'width below a pixel'])(
  'a stop hung in vain is hung again after a change of the %s',
  (change) => {
    const marks = [{ type: 'docTextStyle', attrs: { charStyleId: 'Name' } }]
    const editor = editorWith('。3', { type: 'text', text: '文文文字', marks })
    const p = layout(editor, 45, false)
    const style = document.body.appendChild(document.createElement('style'))
    const named = (size: number, spacing: number) => {
      style.textContent = `[data-doc-style] > span { font-size: ${size}px; letter-spacing: ${spacing}px }`
    }
    named(11, 1)
    p.getBoundingClientRect = () => new DOMRect(0, 0, 44.8, 24)
    let fits = false
    const original = Range.prototype.getBoundingClientRect
    Range.prototype.getBoundingClientRect = function () {
      const at = editor.view.posAtDOM(this.startContainer, this.startOffset) - 1
      if (at < 3) return new DOMRect(at * 15, 0, 15, 12)
      if (fits && at < 5 && p.querySelector('.doc-cjkhang')) return new DOMRect(45, 0, 0, 12)
      return new DOMRect((at - 3) * 10, 12, 10, 12)
    }
    try {
      editor.storage.cjkPunctShrink.hangPunct = true
      document.dispatchEvent(new Event(DOC_CSS_COMMITTED_EVENT))
      expect(p.querySelector('.doc-cjkhang')).toBeNull()
      fits = true
      if (change.startsWith('size')) named(10, 1)
      else if (change.startsWith('spacing')) named(11, 0)
      else p.getBoundingClientRect = () => new DOMRect(0, 0, 45.2, 24)
      document.dispatchEvent(new Event(DOC_CSS_COMMITTED_EVENT))
      expect(p.querySelector('.doc-cjkhang')?.textContent).toBe('。')
    } finally {
      Range.prototype.getBoundingClientRect = original
      style.remove()
    }
  },
)

it('a line of spaced-out characters does not let go of a stop it has no room for', () => {
  const spaced = {
    type: 'text',
    text: '文文文字',
    marks: [{ type: 'docTextStyle', attrs: { charSpacingTwips: 30 } }],
  }
  const editor = editorWith('。', spaced)
  editor.commands.insertContentAt(6, { type: 'hardBreak' })
  editor.commands.insertContentAt(7, '文')
  // jsdom inherits no letter-spacing
  const style = document.body.appendChild(document.createElement('style'))
  style.textContent = '[data-doc-style] > span { letter-spacing: 2px }'
  // four characters of 10 px, each 2 px apart, and no room for the stop: 48 of 51 px
  const p = layout(editor, 51, false)
  const original = Range.prototype.getBoundingClientRect
  Range.prototype.getBoundingClientRect = function () {
    const hung = p.querySelector('.doc-cjkhang')
    const at = editor.view.posAtDOM(this.startContainer, this.startOffset) - 1
    if (at < 3) return new DOMRect(at * (hung ? 12 : 17), 0, hung ? 12 : 17, 12)
    if (at > 4) return new DOMRect(0, 24, 10, 12)
    if (hung) return new DOMRect(at === 3 ? 36 : 48, 0, at === 3 ? 12 : 0, 12)
    return new DOMRect((at - 3) * 12, 12, 10, 12)
  }
  try {
    editor.storage.cjkPunctShrink.hangPunct = true
    document.dispatchEvent(new Event(DOC_CSS_COMMITTED_EVENT))
    expect(p.querySelector('.doc-cjkhang')?.textContent).toBe('。')
  } finally {
    Range.prototype.getBoundingClientRect = original
  }
})

it('a stop hangs after a footnote mark in horizontal text', () => {
  const note = { type: 'docNoteRef', attrs: { id: '1' } }
  expect(hangingStop(editorWith('文字。', note), false)).toBe('。')
})

it('a stop hangs after a REF field that wraps onto the second line', () => {
  const field = {
    type: 'text',
    text: '日本語の文章',
    marks: [{ type: 'refField', attrs: { name: 'here' } }],
  }
  expect(hangingStop(editorWith('文字。', field), false)).toBe('。')
})

it('a stop hangs after a field of one word between Japanese text', () => {
  const field = {
    type: 'text',
    text: 'ABC',
    marks: [{ type: 'refField', attrs: { name: 'here' } }],
  }
  const editor = editorWith('文。', { type: 'text', text: '日本' }, field)
  const word = () => new DOMRect(0, 0, 30, 12)
  expect(hangingStop(editor, false, word)).toBe('。')
})

it('typing a stop after 50 footnotes hangs it without reading character rectangles', () => {
  const runs = Array.from({ length: 50 }, (_, i) => [
    { type: 'text', text: '文'.repeat(106) },
    { type: 'docNoteRef', attrs: { id: String(i + 1) } },
  ])
  const editor = editorWith('字'.repeat(100), ...runs.flat())
  const p = layout(editor, 500, false)
  for (const note of p.querySelectorAll('sup'))
    note.getBoundingClientRect = () => new DOMRect(0, 0, 20, 12)
  const original = Range.prototype.getBoundingClientRect
  const read = vi.fn(() => new DOMRect(0, 0, 10, 12))
  Range.prototype.getBoundingClientRect = read
  try {
    editor.storage.cjkPunctShrink.hangPunct = true
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, '。')
    expect(p.querySelector('.doc-cjkshrink')?.textContent).toBe('。')
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, 'A')
    expect(read.mock.calls.length).toBe(0)
  } finally {
    Range.prototype.getBoundingClientRect = original
  }
})

it('a stop hangs after an inline picture in vertical text', () => {
  const image = { type: 'docInlineImage', attrs: { dataUrl: 'data:image/png;base64,AA==' } }
  expect(hangingStop(editorWith('文字。', image), true)).toBe('。')
})

it('a vertical line counts a tab and a field result before hanging its stop', () => {
  const editor = editorWith(
    '文字。',
    { type: 'text', text: '\t' },
    { type: 'text', text: '1', marks: [{ type: 'instrField', attrs: { instr: 'PAGEREF here' } }] },
  )
  setBodyFieldResults(editor.view, { bodyField: () => '2', hfField: () => null })
  expect(hangingStop(editor, true)).toBe('。')
})
