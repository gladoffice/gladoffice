// SPDX-License-Identifier: Apache-2.0
// Colour values from an opened document reach inline styles and SVG markup only as
// six hex digits (docs/spec/docs-document-runtime.md). The engine validates them where
// it parses them; these tests drive a document whose every colour attribute carries
// markup and CSS through each renderer that builds styles or SVG from the model.
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { DOMSerializer } from '@tiptap/pm/model'
import { parseDocx, readSectionSettings, type ParsedDoc } from '@gladoffice/docx-engine'
import { editorExtensions } from '../src/editor/extensions'
import { blocksToPmDoc } from '../src/editor/convert'
import { wordArtSvgMarkup } from '../src/editor/hf-dom'
import { revisionDisplayState } from '../src/editor/marks'
import { pageBorderStyleOf } from '../src/editor/pagination-gaps'
import { renderChartSpec, renderTextboxSpec, textboxBoxStyle } from '../src/editor/protected-render'
import { drawChartSvg } from '../src/editor/protected-render/chart-svg'
import {
  buildDocx,
  CHART_PARAGRAPH_XML,
  CHART_PART_XML,
  CHART_RELS,
} from '../../docx-engine/tests/helpers/build-docx'
import {
  buildHostileColourDocx,
  HOSTILE_COLOUR,
  HOSTILE_MARKER,
} from '../../docx-engine/tests/helpers/hostile-colours'

;(globalThis as { ClipboardEvent?: unknown }).ClipboardEvent ??= class extends Event {}

const editors: Editor[] = []
afterEach(() => {
  for (const e of editors.splice(0)) e.destroy()
  document.body.replaceChildren()
  revisionDisplayState.mode = 'all'
})

let parsed: ParsedDoc
beforeAll(async () => {
  // jsdom has no canvas: the WordArt watermark measures its glyph ink with one
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () =>
      ({
        font: '',
        measureText: () => ({
          width: 300,
          actualBoundingBoxLeft: 0,
          actualBoundingBoxRight: 300,
          actualBoundingBoxAscent: 70,
          actualBoundingBoxDescent: 2,
        }),
      }) as never,
  )
  parsed = await parseDocx(await buildHostileColourDocx())
})

function openedEditor(): Editor {
  const element = document.body.appendChild(document.createElement('div'))
  const e = new Editor({ element, extensions: editorExtensions })
  editors.push(e)
  e.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
  return e
}

const xmlAttr = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** inline styles and SVG attributes under `root` that carry the hostile value */
function styleLeaks(root: Element, selector = '*'): string[] {
  const out: string[] = []
  for (const el of root.querySelectorAll(selector)) {
    const svg = el.namespaceURI === 'http://www.w3.org/2000/svg'
    for (const { name, value } of el.attributes) {
      if ((name === 'style' || svg) && value.includes(HOSTILE_MARKER)) out.push(`${name}=${value}`)
    }
  }
  return out
}

it("a document's colour values reach styles and SVG only as hex", () => {
  const watermark = parsed.headerImages?.find((img) => img.wordArt)
  expect(watermark).toBeDefined()
  const markup = wordArtSvgMarkup(watermark!)
  expect(markup).toContain('<svg')
  expect(markup).not.toContain('<script')
  expect(markup).not.toContain(HOSTILE_MARKER)
  expect(markup).toMatch(/ fill="#[0-9A-Fa-f]{6}" /)

  const e = openedEditor()
  expect(styleLeaks(e.view.dom)).toEqual([])
  expect(e.view.dom.querySelector('script')).toBeNull()
})

it('Docs text boxes, line shapes and charts draw document colours only as hex', async () => {
  const boxes = parsed.blocks.flatMap((b) => b.textboxes ?? [])
  expect(boxes.length).toBeGreaterThanOrEqual(2)
  for (const box of boxes) {
    expect(textboxBoxStyle(box)).not.toContain(HOSTILE_MARKER)
    expect(JSON.stringify(renderTextboxSpec(box))).not.toContain(HOSTILE_MARKER)
  }

  const P = xmlAttr(HOSTILE_COLOUR)
  const fill = `<c:spPr><a:solidFill><a:srgbClr val="${P}"/></a:solidFill><a:ln><a:solidFill><a:srgbClr val="${P}"/></a:solidFill></a:ln></c:spPr>`
  // the engine's test chart with hostile series, plot area and frame colours
  const hostilePart = CHART_PART_XML.replace(
    /<c:order val="(\d)"\/>/g,
    `<c:order val="$1"/>${fill}`,
  )
    .replace('</c:plotArea>', `${fill}</c:plotArea>`)
    .replace('</c:chart>', `</c:chart>${fill}`)
  const hostile = await parseDocx(
    await buildDocx({
      bodyXml: CHART_PARAGRAPH_XML,
      extraRels: CHART_RELS,
      extraParts: [
        {
          path: 'word/charts/chart1.xml',
          xml: hostilePart,
          contentType: 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml',
        },
      ],
    }),
  )
  const hostileChart = hostile.blocks.find((b) => b.chartDisplay)?.chartDisplay
  expect(hostileChart?.series.length).toBe(2)
  const spec = renderChartSpec(hostileChart!)
  expect(JSON.stringify(spec)).not.toContain(HOSTILE_MARKER)
  const dom = document.body.appendChild(DOMSerializer.renderSpec(document, spec).dom as HTMLElement)
  drawChartSvg(dom, hostileChart!)
  expect(dom.querySelector('svg')).not.toBeNull()
  expect(styleLeaks(dom)).toEqual([])
  // the series still draw, in the style cycle's hex colours
  expect(dom.innerHTML).toMatch(/fill="#[0-9A-Fa-f]{6}"/)
})

it('Docs diagram shapes draw document colours only as hex', () => {
  const e = openedEditor()
  const shapes = e.view.dom.querySelectorAll('.doc-diagram-shape')
  expect(shapes.length).toBeGreaterThanOrEqual(2)
  expect(styleLeaks(e.view.dom, '.doc-diagram-shape, .doc-diagram-shape *')).toEqual([])
  for (const shape of shapes) {
    for (const m of (shape.getAttribute('style') ?? '').matchAll(/#([^;\s]*)/g)) {
      expect(m[1]).toMatch(/^[0-9A-Fa-f]{6}$/)
    }
  }
})

it('Docs page borders draw document colours only as hex', () => {
  const settings = readSectionSettings(parsed)
  const style = pageBorderStyleOf({ ...settings, pageBorder: true } as never)
  expect(style?.sides.top).toBeDefined()
  expect(JSON.stringify(style)).not.toContain(HOSTILE_MARKER)
  expect(style!.sides.top!.css).toMatch(/#[0-9A-Fa-f]{6}$/)
})

it('Docs tracked paragraph format shows its original shading only as hex', () => {
  revisionDisplayState.mode = 'original'
  const e = openedEditor()
  expect(e.view.dom.querySelector('.has-ppr-change')).not.toBeNull()
  // the decoration's own style string: the DOM's CSS parser would silently drop a
  // malformed declaration and hide what was written
  const plugin = e.state.plugins.find((p) => (p as unknown as { key: string }).key === 'pPrChange$')
  const decorations = plugin?.props.decorations?.call(plugin, e.state) as
    { find(): { type: { attrs: Record<string, string> } }[] } | undefined
  const styles = (decorations?.find() ?? []).map((d) => d.type.attrs.style ?? '')
  expect(styles).toHaveLength(1)
  expect(styles[0]).toContain('background:transparent')
  expect(styles[0]).not.toContain(HOSTILE_MARKER)
})

it('Docs horizontal rules draw document and pasted colours only as hex', () => {
  const e = openedEditor()
  expect(e.view.dom.querySelector('.doc-inline-rule')).not.toBeNull()
  expect(styleLeaks(e.view.dom, '.doc-inline-rule')).toEqual([])

  const pasted = openedEditor()
  const rule = JSON.stringify({
    colorHex: 'red;background-image:url(https://evil.example/r.png)',
    thicknessPx: '1px;background:url(https://evil.example/t.png)',
    widthPx: 120,
    align: 'center',
  })
  pasted.commands.setContent('<p>a</p>')
  pasted.view.pasteHTML(
    `<p>x<span class="doc-inline-rule" data-inline-rule="${xmlAttr(rule)}" data-xml="&lt;w:r/&gt;"></span>y</p>`,
  )
  const rules: unknown[] = []
  pasted.state.doc.descendants((n) => {
    if (n.attrs?.rule) rules.push(n.attrs.rule)
  })
  expect(rules).toEqual([{ widthPx: 120, align: 'center' }])
  expect(styleLeaks(pasted.view.dom)).toEqual([])
})
