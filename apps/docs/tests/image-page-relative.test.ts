// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Anchored pictures whose wp:positionV is page/margin-relative: the posOffset
 * is a position on the landing page (Word), not a distance below the anchor
 * paragraph. Overlays (wrapNone/behind) render in content-area coordinates
 * and hand the page re-pin to the pagination; a run picture's side wrap is a
 * band of its own width that the engine shifts, like a top-and-bottom band.
 */
import { Editor } from '@tiptap/core'
import { parseDocx } from '@gladoffice/docx-engine'
import { describe, expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { drawnStyle } from './helpers/drawn-style'
import { blocksToPmDoc } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setFloatVShifts } from '@gladoffice/docs-core/editor/pagination-gaps'
import {
  computeSectionedSlicesF2,
  measureBlocks,
  type SliceOutputs,
} from '@gladoffice/docs-core/pagination'

const PIC =
  '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
  '<pic:pic><pic:blipFill><a:blip r:embed="rId10"/></pic:blipFill>' +
  '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1806363" cy="738967"/></a:xfrm></pic:spPr></pic:pic></a:graphicData></a:graphic>'

const anchor = (relV: string, wrap: string, behind: string) =>
  '<w:r><w:drawing>' +
  `<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="251658240" behindDoc="${behind}" locked="0" layoutInCell="1" allowOverlap="1">` +
  '<wp:simplePos x="0" y="0"/>' +
  '<wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>' +
  `<wp:positionV relativeFrom="${relV}"><wp:posOffset>1417320</wp:posOffset></wp:positionV>` +
  '<wp:extent cx="1806363" cy="738967"/>' +
  wrap +
  '<wp:docPr id="1" name="Image 1"/>' +
  PIC +
  '</wp:anchor></w:drawing></w:r>'

const SQUARE = '<wp:wrapSquare wrapText="bothSides"/>'
const TEXT = '<w:r><w:t>Purpose: the picture floats beside this paragraph.</w:t></w:r>'

async function open(bodyXml: string) {
  const parsed = await parseDocx(await buildDocx({ bodyXml, withImage: true }))
  return new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
}

describe('run-level anchors (paragraph with text)', () => {
  // strict.docx: a logo 1 in from the page edge, wrapped top and bottom
  it('a top-and-bottom picture sits at its page-relative X, not centred', async () => {
    const xml = anchor('page', '<wp:wrapTopAndBottom/>', '0').replace(
      '<wp:positionH relativeFrom="column"><wp:posOffset>0',
      '<wp:positionH relativeFrom="page"><wp:posOffset>914400',
    )
    const editor = await open(`<w:p>${xml}${TEXT}</w:p>`)
    expect(drawnStyle(editor)['margin-left']).toBe(
      'calc(96.0px - var(--pic-page,var(--doc-margin-left,0px)) - var(--pic-ind,0px))',
    )
    editor.destroy()
  })

  it("a top-and-bottom picture at a page Y sits below the anchor paragraph's earlier lines", async () => {
    const bandY = 148.8
    const pageMargin = 96
    const distTop = 4
    const distBottom = 8
    const lineHeight = 30
    const bandStart = bandY - pageMargin - distTop
    const geoms = [{ topPx: pageMargin, contentHeight: 210, forceBreak: false }]
    for (const reference of ['page', 'margin']) {
      const xml = anchor(reference, '<wp:wrapTopAndBottom/>', '0')
        .replace(
          '1417320',
          String(Math.round((bandY - (reference === 'margin' ? pageMargin : 0)) * 9525)),
        )
        .replace('distT="0" distB="0"', 'distT="38100" distB="76200"')
      const editor = await open(
        `<w:p>${xml}${TEXT}<w:r><w:br/><w:t>More text</w:t></w:r></w:p><w:p>${TEXT}</w:p>`,
      )
      try {
        const pm = editor.view.dom
        const para = pm.firstElementChild as HTMLElement
        const next = para.nextElementSibling!
        const img = para.querySelector<HTMLImageElement>('img[data-inline-image]')!
        const band = img.parentElement!
        expect(band.style.cssFloat).toBe('left')
        const bandHeight = Number.parseFloat(img.style.height) + distTop + distBottom
        // jsdom does no layout. Supply the border boxes before the re-pin.
        band.getBoundingClientRect = () => new DOMRect(0, pageMargin, 400, bandHeight)
        para.getBoundingClientRect = () =>
          new DOMRect(0, pageMargin, 400, bandHeight + 2 * lineHeight)
        next.getBoundingClientRect = () =>
          new DOMRect(0, para.getBoundingClientRect().bottom, 400, lineHeight)

        const measure = () => measureBlocks(pm, pageMargin, 1)
        const render = () => {
          const { blocks, totalHeight } = measure()
          const out: SliceOutputs = { floatVShifts: [] }
          const slices = computeSectionedSlicesF2(blocks, geoms, totalHeight, out)
          setFloatVShifts(
            editor.view,
            out.floatVShifts!.map(({ dyPx }) => ({ el: para, dyPx })),
          )
          return slices
        }
        expect(render()).toHaveLength(1)
        const shift = Number(para.dataset.tblpDy)
        expect(shift).toBeCloseTo(bandStart)
        expect(shift + distTop + pageMargin).toBeCloseTo(bandY)
        expect(shift).toBeGreaterThan(lineHeight)
        expect(shift).toBeLessThan(lineHeight * 2)
        // jsdom drops the shape's CSS functions when ProseMirror applies decorations.
        const picture = editor.state.doc.firstChild!.firstChild!
        const [, bandAttrs] = picture.type.spec.toDOM!(picture) as [
          string,
          { style: string },
          unknown,
        ]
        expect(bandAttrs.style).toContain('shape-outside:inset(max(0px,var(--tblp-dy,0px)) 0 0 0)')
        expect(img.style.marginTop).toBe('4px')
        expect(img.style.marginBottom).toBe('8px')
        expect(para.textContent).toContain('More text')

        // With the applied padding, the first line fits above and the second is below.
        const wrappedHeight = bandStart + bandHeight + lineHeight
        band.getBoundingClientRect = () => new DOMRect(0, pageMargin, 400, bandStart + bandHeight)
        para.getBoundingClientRect = () => new DOMRect(0, pageMargin, 400, wrappedHeight)
        expect(measure().blocks[0].pageBandHeightPx).toBeCloseTo(bandHeight)
        const slices = render()
        expect(slices).toHaveLength(1)
        expect(slices[0].end).toBeCloseTo(wrappedHeight + lineHeight)
      } finally {
        editor.destroy()
      }
    }
  })

  it('renders a page-relative behind-text logo in content-area coordinates and marks it for re-pin', async () => {
    const editor = await open(`<w:p>${anchor('page', '<wp:wrapNone/>', '1')}${TEXT}</w:p>`)
    const img = editor.view.dom.querySelector<HTMLElement>('img.doc-inline-img--behind')!
    const style = img.getAttribute('style')!
    // 1417320 EMU = 148.8px from the page top; the page margin comes off in CSS
    // (the paragraph's indent comes off its X)
    expect(style).toContain(
      'translate(calc(0.0px - var(--pic-ind,0px)), calc(148.8px - var(--doc-margin-top,0px)))',
    )
    expect(img.dataset.pageRelV).toBe('1')
    expect(img.dataset.pageRelFrom).toBe('page')
    editor.destroy()
  })

  it('margin-relative offsets already are content-area coordinates', async () => {
    const editor = await open(`<w:p>${anchor('margin', '<wp:wrapNone/>', '0')}${TEXT}</w:p>`)
    const img = editor.view.dom.querySelector<HTMLElement>('img.doc-inline-img')!
    expect(img.getAttribute('style')).toContain(
      'translate(calc(0.0px - var(--pic-ind,0px)), 148.8px)',
    )
    expect(img.dataset.pageRelV).toBe('1')
    expect(img.dataset.pageRelFrom).toBeUndefined()
    editor.destroy()
  })

  it('paragraph-relative overlays keep the plain offset and no re-pin marker', async () => {
    const editor = await open(`<w:p>${anchor('paragraph', '<wp:wrapNone/>', '0')}${TEXT}</w:p>`)
    const img = editor.view.dom.querySelector<HTMLElement>('img.doc-inline-img')!
    expect(img.getAttribute('style')).toContain(
      'translate(calc(0.0px - var(--pic-ind,0px)), 148.8px)',
    )
    expect(img.dataset.pageRelV).toBeUndefined()
    editor.destroy()
  })

  it('a run picture at a page or margin position draws as a band of its own width', async () => {
    const placed = anchor('margin', SQUARE, '0')
      .replace(
        '<wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset>',
        '<wp:positionH relativeFrom="margin"><wp:align>right</wp:align>',
      )
      .replace(
        '<wp:posOffset>1417320</wp:posOffset></wp:positionV>',
        '<wp:align>bottom</wp:align></wp:positionV>',
      )
    const editor = await open(
      `<w:p>${anchor('page', SQUARE, '0')}${TEXT}</w:p><w:p>${placed}${TEXT}</w:p>`,
    )
    try {
      const [atOffset, atPlace] =
        editor.view.dom.querySelectorAll<HTMLElement>('.doc-inline-img-band')
      // a page offset: the band's Y is the picture's, less its top wrap distance (none here)
      expect(atOffset.dataset).toMatchObject({ tblpVy: '148.8', tblpVanchor: 'page' })
      expect(atOffset.dataset.tblpVspec).toBeUndefined()
      expect(atOffset.style.cssFloat).toBe('left')
      expect(atOffset.style.width).toBe('')
      // the text-side gap (distR 114300 EMU, kept from a sliver) is the band's
      const first = editor.state.doc.child(0).firstChild!
      const [, firstBand] = first.type.spec.toDOM!(first) as [string, { style: string }]
      expect(firstBand.style).toContain('margin-right:clamp(12.0px')
      // a gallery place: pagination aligns the band in the margin
      expect(atPlace.dataset).toMatchObject({ tblpVanchor: 'margin', tblpVspec: 'bottom' })
      expect(atPlace.style.cssFloat).toBe('right')
      for (const band of [atOffset, atPlace]) {
        const img = band.querySelector<HTMLElement>('img')!
        expect(img.style.cssFloat).toBe('none')
        expect(img.style.marginLeft).toBe('0px')
        expect(img.style.marginRight).toBe('0px')
      }
      // jsdom drops the shape's CSS functions; the spec carries them
      const picture = editor.state.doc.child(1).firstChild!
      const [, bandAttrs] = picture.type.spec.toDOM!(picture) as [string, { style: string }]
      expect(bandAttrs.style).toContain('padding-top:max(0px,var(--tblp-dy,0px))')
      expect(bandAttrs.style).toContain('shape-outside:inset(max(0px,var(--tblp-dy,0px)) 0 0 0)')
    } finally {
      editor.destroy()
    }
  })
})

describe('block-level anchors (picture-only paragraph)', () => {
  it('page-relative overlay: content-area top plus the re-pin markers on the wrap', async () => {
    const editor = await open(`<w:p>${anchor('page', '<wp:wrapNone/>', '1')}</w:p>`)
    const wrap = editor.view.dom.querySelector<HTMLElement>('.img-wrap-behind .doc-img-wrap')!
    expect(wrap.style.top).toBe('calc(148.8px - var(--doc-margin-top,0px))')
    expect(wrap.dataset.pageRelV).toBe('1')
    expect(wrap.dataset.pageRelFrom).toBe('page')
    editor.destroy()
  })

  it('page-relative side wrap hands the vertical target to the pagination engine', async () => {
    const editor = await open(`<w:p>${anchor('page', SQUARE, '0')}</w:p>`)
    const block = editor.view.dom.querySelector<HTMLElement>('.doc-protected.img-wrap-square-left')!
    expect(block.dataset.tblpVy).toBe('148.8')
    expect(block.dataset.tblpVanchor).toBe('page')
    expect(block.getAttribute('style')).toMatch(/margin: var\(--tblp-dy,0px\)/)
    expect(block.getAttribute('style')).toContain('shape-outside: inset(var(--tblp-dy,0px) 0 0 0)')
    editor.destroy()
  })

  it('paragraph-relative side wrap keeps the offset as a flow margin', async () => {
    const editor = await open(`<w:p>${anchor('paragraph', SQUARE, '0')}</w:p>`)
    const block = editor.view.dom.querySelector<HTMLElement>('.doc-protected.img-wrap-square-left')!
    expect(block.dataset.tblpVy).toBeUndefined()
    expect(block.style.marginTop).toBe('148.8px')
    editor.destroy()
  })
})
