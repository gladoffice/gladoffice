// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Placeholder prompts (docs/spec/editors.md, Layouts): an empty placeholder, as the editor
// makes it or a .pptx imports it, shows "Click to add title" on the editing canvas only,
// as PowerPoint does; the show, exports, print and thumbnails leave it out.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { PRINT_DEFAULTS, type PrintLayout } from '../../export/print'
import { withRenderedPage } from '../../export/rasterize'
import { createDocument, createPage, createText } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import AudienceSlide from '../dialogs/AudienceSlide.svelte'
import PresentMode from '../dialogs/PresentMode.svelte'
import PrintSheets from '../print/PrintSheets.svelte'
import PageRenderer from './PageRenderer.svelte'
import PageThumbnail from './PageThumbnail.svelte'
import { promptsContext } from './prompts'

beforeAll(() => {
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve() } })
})
afterEach(() => {
  ui.presenting = false
  document.body.replaceChildren()
})

/** a deck whose slide has an empty title and subtitle */
function deck() {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  const page = createPage()
  page.elements = [
    { ...createText({ text: '', x: 100, y: 100, width: 1700, height: 200 }), placeholder: 'title' },
    {
      ...createText({ text: '', x: 100, y: 400, width: 1700, height: 100 }),
      placeholder: 'subtitle',
    },
  ]
  doc.pages = [page]
  return doc
}
const target = () => document.body.appendChild(document.createElement('div'))
/** what a render shows of the prompts, and how many text boxes it drew */
const prompts = (node: ParentNode) => ({
  boxes: node.querySelectorAll('[data-prompt]').length,
  text: /Click to add/.test(node.textContent ?? ''),
  drawn: node.querySelectorAll('[data-el-type="text"]').length,
})
/** the placeholders drawn, empty */
const none = { boxes: 0, text: false, drawn: 2 }

describe('placeholder prompts', () => {
  it('the editing canvas shows them', () => {
    const doc = deck()
    const app = mount(PageRenderer, {
      target: target(),
      props: { page: doc.pages[0]!, width: doc.width, height: doc.height },
      context: promptsContext(() => true),
    })
    flushSync()
    expect(prompts(document.body)).toEqual({ boxes: 2, text: true, drawn: 2 })
    void unmount(app)
  })

  it('a placeholder with its layout’s text style shows its prompt in that style', () => {
    const doc = deck()
    const title = doc.pages[0]!.elements[0]!
    if (title.type === 'text')
      title.paragraphs = [{ inherited: {}, runs: [{ text: '', color: '#ff0000' }] }]
    const app = mount(PageRenderer, {
      target: target(),
      props: { page: doc.pages[0]!, width: doc.width, height: doc.height },
      context: promptsContext(() => true),
    })
    flushSync()
    const shown = document.body.querySelector('[data-prompt]')!
    expect(shown.textContent).toContain('Click to add title')
    expect(shown.innerHTML).toMatch(/color: (#ff0000|rgb\(255, 0, 0\))/)
    void unmount(app)
  })

  it('a page exported (PNG, JPEG, PDF, HTML, AI picture) leaves them out', async () => {
    const doc = deck()
    const seen = await withRenderedPage(doc.pages[0]!, doc.width, doc.height, async (node) =>
      prompts(node),
    )
    expect(seen).toEqual(none)
  })

  it('a thumbnail leaves them out', () => {
    const doc = deck()
    const app = mount(PageThumbnail, {
      target: target(),
      props: { page: doc.pages[0]!, width: doc.width, height: doc.height, targetWidth: 200 },
    })
    flushSync()
    expect(prompts(document.body)).toEqual(none)
    void unmount(app)
  })

  it('the show and the audience window leave them out', () => {
    const doc = deck()
    editor.loadDoc(doc)
    ui.presenting = true
    const show = mount(PresentMode, { target: target() })
    flushSync()
    expect(prompts(document.body)).toEqual(none)
    void unmount(show)
    const audience = mount(AudienceSlide, {
      target: target(),
      props: { show: { doc, index: 0, nav: 'forward', clicks: 0 }, onKey: () => {} },
    })
    flushSync()
    expect(prompts(document.body)).toEqual(none)
    void unmount(audience)
  })

  it('print leaves them out, in every layout', () => {
    const doc = deck()
    for (const layout of ['slides', 'notes', 'outline', 'handouts'] as PrintLayout[]) {
      const app = mount(PrintSheets, {
        target: target(),
        props: { doc, options: { ...PRINT_DEFAULTS, layout }, sheets: [[0]] },
      })
      flushSync()
      // the outline lists the slides' text, it draws no boxes
      expect(prompts(document.body), layout).toEqual({
        ...none,
        drawn: layout === 'outline' ? 0 : 2,
      })
      void unmount(app)
      document.body.replaceChildren()
    }
  })
})
