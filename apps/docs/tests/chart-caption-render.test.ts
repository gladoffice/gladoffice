// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** chart + caption in one paragraph: plot on top, caption text under it, caption not field-editable */
import { Editor } from '@tiptap/core'
import { parseDocx } from '@gladoffice/docx-engine'
import { describe, expect, it, vi } from 'vitest'
import {
  buildDocx,
  CHART_PARAGRAPH_XML,
  CHART_PART_XML,
  CHART_RELS,
} from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'

const line = vi.hoisted(() => ({ lost: false }))
vi.mock('@gladoffice/docs-core/editor/load-until-there', async (original) => {
  const real = await original<typeof import('@gladoffice/docs-core/editor/load-until-there')>()
  const loadUntilThere: typeof real.loadUntilThere = (load, signal) =>
    real.loadUntilThere(async () => {
      if (line.lost) throw new TypeError('Failed to fetch dynamically imported module')
      return load()
    }, signal)
  return { loadUntilThere }
})

const CAPTION =
  '<w:r><w:t xml:space="preserve">Figure </w:t></w:r>' +
  '<w:fldSimple w:instr=" SEQ Figure \\* ARABIC "><w:r><w:t>1</w:t></w:r></w:fldSimple>' +
  '<w:r><w:t xml:space="preserve">: Filler comparison</w:t></w:r>'

describe('chart caption rendering', () => {
  it('renders the SVG chart with the caption below and keeps the caption read-only', async () => {
    const parsed = await parseDocx(
      await buildDocx({
        bodyXml: CHART_PARAGRAPH_XML.replace('</w:r></w:p>', `</w:r>${CAPTION}</w:p>`),
        extraRels: CHART_RELS,
        extraParts: [
          {
            path: 'word/charts/chart1.xml',
            xml: CHART_PART_XML,
            contentType: 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml',
          },
        ],
      }),
    )
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: blocksToPmDoc(parsed.blocks) as never,
    })
    const chart = editor.view.dom.querySelector<HTMLElement>('.doc-protected-chart')
    expect(chart).toBeTruthy()
    // the drawing loads on first use (docs-print chunk)
    await vi.waitFor(() => expect(chart!.querySelector('.doc-chart-svg')).toBeTruthy())
    const caption = chart!.querySelector<HTMLElement>('.doc-chart-caption .doc-field-text')
    expect(caption?.textContent).toBe('Figure 1: Filler comparison')
    expect(chart!.querySelector('.doc-chart')!.compareDocumentPosition(caption!) & 4).toBeTruthy()

    caption!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    caption!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0 }))
    expect(caption!.getAttribute('contenteditable')).toBe('false')
    editor.destroy()
  })

  it('a chart opened while the connection is gone gets its plot once it is back', async () => {
    const parsed = await parseDocx(
      await buildDocx({
        bodyXml: CHART_PARAGRAPH_XML,
        extraRels: CHART_RELS,
        extraParts: [
          {
            path: 'word/charts/chart1.xml',
            xml: CHART_PART_XML,
            contentType: 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml',
          },
        ],
      }),
    )
    line.lost = true
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: blocksToPmDoc(parsed.blocks) as never,
    })
    await new Promise((resolve) => setTimeout(resolve))
    expect(editor.view.dom.querySelector('.doc-protected-chart')).toBeTruthy()
    expect(editor.view.dom.querySelector('.doc-chart-svg')).toBeNull()
    line.lost = false
    window.dispatchEvent(new Event('online'))
    await vi.waitFor(() => expect(editor.view.dom.querySelector('.doc-chart-svg')).toBeTruthy())
    editor.destroy()
  })

  it('a chart whose drawing does not load shows its values', async () => {
    vi.resetModules()
    vi.doMock('@gladoffice/docs-core/editor/protected-render/chart-svg', () => {
      throw new TypeError('Failed to fetch dynamically imported module')
    })
    const { editorExtensions: extensions } = await import('@gladoffice/docs-core/editor/extensions')
    const parsed = await parseDocx(
      await buildDocx({
        bodyXml: CHART_PARAGRAPH_XML,
        extraRels: CHART_RELS,
        extraParts: [
          {
            path: 'word/charts/chart1.xml',
            xml: CHART_PART_XML,
            contentType: 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml',
          },
        ],
      }),
    )
    const editor = new Editor({
      element: document.createElement('div'),
      extensions,
      content: blocksToPmDoc(parsed.blocks) as never,
    })
    const values = () => editor.view.dom.querySelector<HTMLElement>('.doc-chart-data')
    await vi.waitFor(() => expect(values()?.style.display).toBe('table'), 20_000)
    expect(editor.view.dom.querySelector('.doc-chart-svg')).toBeNull()
    editor.destroy()
    vi.doUnmock('@gladoffice/docs-core/editor/protected-render/chart-svg')
    vi.resetModules()
  })

  // strict.docx: "This is a chart:" then the inline chart, on one line in Word
  it("text before an inline chart stays on the chart's line, before the plot", async () => {
    const parsed = await parseDocx(
      await buildDocx({
        bodyXml: CHART_PARAGRAPH_XML.replace(
          '<w:p><w:r><w:drawing>',
          '<w:p><w:r><w:t xml:space="preserve">This is a chart: </w:t></w:r><w:r><w:drawing>',
        ),
        extraRels: CHART_RELS,
        extraParts: [
          {
            path: 'word/charts/chart1.xml',
            xml: CHART_PART_XML,
            contentType: 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml',
          },
        ],
      }),
    )
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: blocksToPmDoc(parsed.blocks) as never,
    })
    const chart = editor.view.dom.querySelector<HTMLElement>('.doc-protected-chart')
    await vi.waitFor(() => expect(chart!.querySelector('.doc-chart-svg')).toBeTruthy())
    expect(chart!.classList.contains('doc-chart-text-before')).toBe(true)
    const lead = chart!.querySelector<HTMLElement>('.doc-chart-caption')
    expect(lead?.textContent?.trim()).toBe('This is a chart:')
    // the text comes before the plot in the line
    expect(lead!.compareDocumentPosition(chart!.querySelector('.doc-chart')!) & 4).toBeTruthy()
    editor.destroy()
  })
})
