// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseDocx, readPageColor, readSections, saveDocx } from '@gladoffice/docx-engine'
import { insertParityBlanks, pageNumbers, sectionGeoms } from '@gladoffice/docs-core/pagination'
import { syncColumnSeparators } from '@gladoffice/docs-core/editor/pagination-gaps'
import { copySheet, createHolder } from '../src/web/pdf-export/sheets'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { LANGS, type Lang } from '@gladoffice/i18n'
import {
  DEFAULT_SECTION,
  PAGE_MARK,
  TOTAL_PAGES_MARK,
  type HeaderFooter,
} from '@gladoffice/docx-engine'

// the page sizes below are Letter's; a section without w:pgSz opens as A4
const LETTER = { ...DEFAULT_SECTION, pageWidth: 12240, pageHeight: 15840 }
import { measureBlocks, sliceWithLineSplit, type PageSlice } from '@gladoffice/docs-core/pagination'
import { syncPreviewLineNumbers } from '@gladoffice/docs-core/editor/line-numbers'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import Pagination from '../src/web-svelte/PagePreview.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import { snapshotPreview } from '../src/renderer/pagination-preview-snapshot'
import type { PreviewProps } from '../src/renderer/pagination-preview-props'
import { resolveHf } from '@gladoffice/docs-core/editor/hf-sections'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { edit, p } from './helpers/cell-file'
import { pictureFieldDocx } from './helpers/sub-editor-pictures'

vi.mock('react', () => {
  throw new Error('Svelte pagination must not import React')
})
vi.mock('@gladoffice/docs-core/pagination', async (load) => {
  const original = await load<typeof import('@gladoffice/docs-core/pagination')>()
  return { ...original, measureBlocks: vi.fn(), sliceWithLineSplit: vi.fn() }
})
vi.mock('@gladoffice/docs-core/editor/line-numbers', () => ({ syncPreviewLineNumbers: vi.fn() }))
const disposers: (() => Promise<void>)[] = []
const slices: PageSlice[] = [0, 1, 2].map((i) => ({
  start: i * 800,
  end: (i + 1) * 800,
  section: 0,
}))
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: (text: string) => ({ width: text.length * 7 }),
  } as unknown as CanvasRenderingContext2D)
  vi.mocked(sliceWithLineSplit).mockReturnValue(slices.map((slice) => ({ ...slice })))
  vi.mocked(measureBlocks).mockImplementation((pm) => ({
    blocks: [...pm.children].map((el, i) => ({
      top: i * 800,
      height: 100,
      el: el as HTMLElement,
      docxIndex: i,
    })),
    totalHeight: 2200,
    floats: [],
  }))
})
afterEach(async () => {
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  vi.clearAllMocks()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})
function source(text = 'Actual content') {
  const editor = document.body.appendChild(document.createElement('div'))
  editor.innerHTML = `<div class="doc-zoom" style="zoom: 1.5"><div class="editor-scroll"><div class="ProseMirror"><p data-idx="0"><strong>${text}</strong></p><p data-idx="1">Second</p><p data-idx="2">Third</p></div></div></div>`
  return editor.querySelector<HTMLElement>('.ProseMirror')!
}
async function setup(extra: Partial<PreviewProps> = {}) {
  const pm = extra.source ?? source()
  const opener = document.body.appendChild(document.createElement('button'))
  opener.focus()
  const target = document.body.appendChild(document.createElement('div'))
  const close = vi.fn()
  const exportPdf = vi.fn()
  const clear = vi.fn()
  const props = createComponentProps<PreviewProps>({
    lang: 'en' as Lang,
    source: pm,
    section: { ...LETTER },
    canvasTop: 0,
    sections: [],
    parsed: { styles: new Map(), blocks: [] },
    sectionEnds: () => new Set(),
    hfParts: {},
    colMode: 'none' as const,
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
    onClose: close,
    onExportPdf: exportPdf,
    clearPageGaps: clear,
    ...extra,
  })
  const component = mount(Pagination, { target, props })
  flushSync()
  await tick()
  let mounted = true
  const dispose = async () => {
    if (mounted) {
      mounted = false
      await unmount(component)
    }
  }
  disposers.push(dispose)
  return { target, props, pm, close, exportPdf, clear, opener, dispose }
}
it('10-columns draws Word separator rules in the editor and PDF sheet', async () => {
  const parsed = await parseDocx(
    new Uint8Array(readFileSync(join(__dirname, '../../../fixtures/docs/10-columns.docx'))),
  )
  const sections = readSections(parsed)
  const si = sections.findIndex((s) => s.settings.columns === 3)
  // Word page 1: the three-column area is y=427.1..664.7pt;
  // separators x=219.43/375.87pt, centred in the 18pt gaps.
  const page: PageSlice = {
    start: 0,
    end: 1400,
    section: 0,
    regions: [
      { top: 0, height: 473.47, section: 0, columns: [{ start: 0, end: 300 }] },
      {
        top: 473.47,
        height: 316.8,
        section: si,
        columns: [
          { start: 300, end: 650 },
          { start: 650, end: 1000 },
          { start: 1000, end: 1300 },
        ],
      },
      { top: 790.27, height: 140, section: si + 1, columns: [{ start: 1300, end: 1400 }] },
    ],
  }
  vi.mocked(sliceWithLineSplit).mockReturnValue([page])
  const pm = source()
  pm.replaceChildren(
    ...parsed.blocks.map((b) => {
      const p = document.createElement('p')
      p.dataset.idx = String(b.docxIndex)
      p.textContent = b.runs?.map((r) => r.text).join('') ?? ''
      return p
    }),
  )
  const ui = await setup({ source: pm, sections, section: sections[0].settings })
  const sheet = ui.target.querySelector<HTMLElement>('.pv-page')!
  const rules = [...sheet.querySelectorAll<HTMLElement>('.doc-column-separator')]
  expect(rules).toHaveLength(2)
  expect(rules.map((r) => Math.round(parseFloat(r.style.left) * 75) / 100)).toEqual([
    219.43, 375.87,
  ])
  for (const rule of rules) expect(parseFloat(rule.style.height)).toBeCloseTo(316.8)
  expect(rules[0].style.borderLeft).toBe('0.5pt solid rgb(0, 0, 0)')
  const wrap = document.body.appendChild(document.createElement('div'))
  wrap.innerHTML = '<div class="doc-page"></div>'
  syncColumnSeparators(wrap, [page], sections, sectionGeoms(sections), 1)
  const canvas = [...wrap.querySelectorAll<HTMLElement>('.doc-column-separator')]
  expect(canvas.map((r) => r.style.cssText)).toEqual(rules.map((r) => r.style.cssText))
  const holder = createHolder(ui.target)
  const copy = await copySheet(sheet, holder)
  expect(
    [...copy.querySelectorAll<HTMLElement>('.doc-column-separator')].map((r) => r.style.cssText),
  ).toEqual(rules.map((r) => r.style.cssText))
  syncColumnSeparators(wrap, [], sections, sectionGeoms(sections), 1)
  expect(wrap.querySelector('.doc-column-separator')).toBeNull()
})
it('Docs print preview links never navigate the editor frame', async () => {
  const onOpenLink = vi.fn()
  const ui = await setup({
    source: source('<a href="https://example.com/page">site</a>'),
    onOpenLink,
  })
  const link = ui.target.querySelector<HTMLAnchorElement>('.pv-content a[href]')
  expect(link).not.toBeNull()
  for (const ctrlKey of [false, true]) {
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey })
    link!.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
    expect(onOpenLink).toHaveBeenCalledTimes(ctrlKey ? 1 : 0)
  }
  expect(onOpenLink).toHaveBeenCalledWith('https://example.com/page')
})
it('Docs Svelte preview snapshots its own editor and restores zoom and measurement state', async () => {
  const other = source('Wrong editor')
  const pm = source()
  const before = pm.innerHTML
  vi.mocked(measureBlocks).mockImplementationOnce((measured) => {
    expect(measured).toBe(pm)
    expect(pm.closest<HTMLElement>('.doc-zoom')!.style.zoom).toBe('1')
    expect(pm.classList.contains('measuring-columns')).toBe(true)
    return {
      blocks: [{ top: 0, height: 2200 }],
      totalHeight: 2200,
      floats: [],
    }
  })
  const ui = await setup({ source: pm, colMode: 'mixed' })
  expect(ui.clear).toHaveBeenCalledOnce()
  expect(pm.innerHTML).toBe(before)
  expect(pm.closest<HTMLElement>('.doc-zoom')!.style.zoom).toBe('1.5')
  expect(pm.classList.contains('measuring-columns')).toBe(false)
  expect(other.closest<HTMLElement>('.doc-zoom')!.style.zoom).toBe('1.5')
  expect(ui.target.querySelectorAll('.pv-page')).toHaveLength(3)
  expect(ui.target.querySelector('.pv-content strong')!.textContent).toBe('Actual content')
  expect(ui.target.textContent).not.toContain('Wrong editor')
  expect(ui.target.querySelector('.pv-scroll')!.getAttribute('aria-hidden')).toBe('true')
  expect([...ui.target.querySelectorAll('.pv-page')].every((el) => el.hasAttribute('inert'))).toBe(
    true,
  )
  expect(syncPreviewLineNumbers).toHaveBeenCalledWith(
    ui.target.querySelector('.pv-scroll'),
    expect.any(Array),
    undefined,
  )
})
it('Docs Svelte preview preserves section geometry rich header variants and page fields', async () => {
  const rich: HeaderFooter = {
    text: `Page ${PAGE_MARK}/${TOTAL_PAGES_MARK}`,
    pageNumber: true,
    paras: [
      {
        runs: [
          {
            text: `Page ${PAGE_MARK}/${TOTAL_PAGES_MARK}`,
            bold: true,
            italic: true,
            underline: true,
          },
        ],
      },
      {
        runs: [],
        cells: [{ widthTwips: 1440, paras: [[{ text: 'Table cell', bold: true }]] }],
      },
      { runs: [{ text: 'Left\tRight' }], tabStops: [{ pos: 3000, val: 'right' }] },
      {
        runs: [{ text: 'Floating box' }],
        boxAnchored: true,
        box: {
          id: 1,
          widthPx: 100,
          posHRel: 'margin',
          posXPx: 20,
          posVRel: 'paragraph',
          posYPx: 30,
          anchorPara: 0,
        },
      },
    ],
  }
  const ui = await setup({
    section: { ...LETTER, marginLeft: 720, marginRight: 2160 },
    mirrorMargins: true,
    hf: {
      header: rich,
      footer: { text: `Footer ${PAGE_MARK}` },
      headerFirst: { text: 'First header' },
      footerFirst: null,
      headerEven: { text: 'Even header' },
      footerEven: null,
      titlePg: true,
      evenOddHf: true,
    },
  })
  const pages = [...ui.target.querySelectorAll<HTMLElement>('.pv-page')]
  expect(pages[0].querySelector('.page-hf-header')!.textContent).toBe('First header')
  expect(pages[1].querySelector('.page-hf-header')!.textContent).toBe('Even header')
  expect(pages[2].querySelector('.page-hf-header')!.textContent).toContain('Page 3/3')
  expect(pages[2].querySelector('.page-hf-cell')!.textContent).toBe('Table cell')
  expect(pages[2].querySelector('.page-hf-header span[style*="font-weight"]')).not.toBeNull()
  expect(pages[2].querySelector('.page-hf-tabbed')).not.toBeNull()
  expect(pages[2].querySelector<HTMLElement>('.page-hf-textbox')!.style.top).toBe('30px')
  expect(pages[2].querySelector('.page-hf-footer')!.textContent).toBe('Footer 3')
  expect(pages[0].style.width).toBe('816px')
  expect(pages[0].style.getPropertyValue('--pv-ml')).toBe('48px')
  expect(pages[1].style.getPropertyValue('--pv-ml')).toBe('144px')
  const pending = { text: 'Pending header' }
  ui.props.resolveHf = () => ({ value: pending })
  await tick()
  expect(pages[0].querySelector('.page-hf-header')!.textContent).toBe('Pending header')
})

const section = (firstBlockIndex: number, lastBlockIndex: number) => ({
  settings: { ...LETTER },
  firstBlockIndex,
  lastBlockIndex,
  sectPrXml: '',
  startType: 'nextPage' as const,
  titlePg: true,
  headerRefs: {},
  footerRefs: {},
})

it('Docs Svelte preview preserves mixed paper sizes section numbering and pending strips', async () => {
  vi.mocked(sliceWithLineSplit).mockReturnValue([
    { start: 0, end: 800, section: 0 },
    { start: 800, end: 1600, section: 1 },
  ])
  const first = { ...section(0, 0), pageNumberStart: 3, pageNumberFmt: 'upperRoman' }
  const second = {
    ...section(1, 2),
    pageNumberStart: 7,
    settings: {
      ...DEFAULT_SECTION,
      pageWidth: 15840,
      pageHeight: 12240,
      orientation: 'landscape' as const,
    },
  }
  const resolve = vi.fn((_sections, index, kind, variant) => ({
    value: { text: `${index} ${kind} ${variant} ${PAGE_MARK}` },
  }))
  const ui = await setup({ sections: [first, second], resolveHf: resolve })
  const pages = [...ui.target.querySelectorAll<HTMLElement>('.pv-page')]
  expect(pages.map((page) => page.style.width)).toEqual(['816px', '1056px'])
  expect(pages.map((page) => page.style.height)).toEqual(['1056px', '816px'])
  expect(pages[0].querySelector('.page-hf-header')!.textContent).toBe('0 header first III')
  expect(pages[1].querySelector('.page-hf-footer')!.textContent).toBe('1 footer first 7')
  expect(resolve).toHaveBeenCalledWith(expect.any(Array), 1, 'header', 'first')
})

it('Docs preview lays every sheet out at the width the pages were measured at', async () => {
  vi.mocked(sliceWithLineSplit).mockReturnValue([
    { start: 0, end: 800, section: 0 },
    { start: 800, end: 1600, section: 1 },
  ])
  const part = (lastBlockIndex: number, pageWidth: number) => ({
    settings: { ...LETTER, pageWidth },
    firstBlockIndex: lastBlockIndex,
    lastBlockIndex,
    sectPrXml: '',
    startType: 'nextPage' as const,
    headerRefs: {},
    footerRefs: {},
    titlePg: false,
  })
  const sections = [part(0, 12240), part(2, 15840)]
  const widths = async (stamped: boolean) => {
    const pm = source()
    // the canvas stamps each block with its section's width in Print Layout only
    if (stamped)
      for (const el of pm.querySelectorAll<HTMLElement>('p')) {
        el.className = 'doc-col-block'
        el.style.setProperty('--doc-content-w', '624px')
      }
    const ui = await setup({ source: pm, sections })
    return [...ui.target.querySelectorAll<HTMLElement>('.pv-offset')].map((el) => el.style.width)
  }
  // 15840 twips of the widest paper less the first section's margins
  expect(await widths(true)).toEqual(['864px', '864px'])
  expect(await widths(false)).toEqual(['624px', '864px'])
})

it('Docs Svelte preview restores an existing measurement state after a failed snapshot', async () => {
  const ui = await setup({ colMode: 'mixed' })
  ui.pm.classList.add('measuring-columns')
  vi.mocked(measureBlocks).mockImplementationOnce(() => {
    throw new Error('Measurement failed')
  })
  expect(() => snapshotPreview(ui.props)).toThrow('Measurement failed')
  expect(ui.pm.classList.contains('measuring-columns')).toBe(true)
  expect(ui.pm.closest<HTMLElement>('.doc-zoom')!.style.zoom).toBe('1.5')
})
it('a vertical table repeats its header beside the continued rows without lowering the text', async () => {
  const pm = source()
  pm.innerHTML =
    '<table class="doc-vert-block" data-idx="0"><tr><td>Head</td></tr><tr><td>Body</td></tr></table><p class="doc-vert-block" data-idx="1">After</p>'
  vi.mocked(measureBlocks).mockReturnValue({
    blocks: [
      { el: pm.querySelector('table')!, top: 0, height: 700 },
      { el: pm.querySelector('p')!, top: 700, height: 100 },
    ],
    totalHeight: 800,
    floats: [],
  })
  vi.mocked(sliceWithLineSplit).mockReturnValue([
    { start: 0, end: 500, section: 0 },
    { start: 500, end: 800, section: 0, repeatHeader: { top: 0, height: 35 } },
  ])
  const settings = { ...LETTER, textDirection: 'tbRl' as const }
  const { target } = await setup({
    source: pm,
    section: settings,
    sections: [{ ...section(0, 1), settings }],
  })
  const [head, body] = target.querySelectorAll<HTMLElement>('[data-pv-page="1"] .pv-clip')
  const header = getComputedStyle(head.querySelector('table')!)
  expect(header.visibility).toBe('visible')
  expect(getComputedStyle(head.querySelector('p')!).visibility).toBe('hidden')
  expect(header.clipPath).toBe('inset(-1in 0.00px -1in 665.00px)')
  expect(header.getPropertyValue('--pv-vdx')).toBe('-76.00px')
  expect(parseFloat(head.style.height) + parseFloat(head.style.marginBottom)).toBe(0)
  expect(body.style.height).toBe('960px')
  const text = getComputedStyle(body.querySelector('p')!)
  expect(text.visibility).toBe('visible')
  expect(text.getPropertyValue('--pv-vdx')).toBe('289.00px')
  expect(text.getPropertyValue('--pv-vdy')).toBe('-200.00px')
})

it('Docs Svelte preview preserves columns repeated headers notes watermarks and markup', async () => {
  vi.mocked(sliceWithLineSplit).mockReturnValue([
    {
      start: 0,
      end: 1600,
      section: 0,
      regions: [
        {
          top: 0,
          height: 800,
          section: 0,
          columns: [
            { start: 0, end: 800 },
            { start: 800, end: 1600, repeatHeader: { top: 0, height: 25 } },
          ],
        },
      ],
    },
    { start: 1600, end: 2400, section: 0, repeatHeader: { top: 0, height: 25 } },
  ])
  const pm = source()
  const marker = pm.querySelector('strong')!
  marker.className = 'doc-comment'
  marker.setAttribute('data-comment-ids', '7')
  marker.getClientRects = () =>
    [{ top: 50, bottom: 66, left: 10, right: 50, width: 40, height: 16 }] as unknown as DOMRectList
  const ui = await setup({
    source: pm,
    colMode: 'mixed',
    watermark: 'Draft',
    watermarkDirty: true,
    comments: [
      { id: '7', author: 'A', initials: 'AB', text: 'Check this' },
      { id: '8', parentId: '7', author: 'B', text: 'Reply' },
    ],
    pageFootnotesOf: () => [
      [
        {
          id: 'f1',
          no: 1,
          text: 'Note',
          height: 30,
          richParas: [[{ text: 'Rich note', bold: true, italic: true, color: 'FF0000' }]],
        },
      ],
    ],
    endnoteItems: [{ id: 'e1', no: 1, text: 'Endnote', height: 25 }],
  })
  expect(ui.target.querySelectorAll('.pv-col')).toHaveLength(2)
  expect(ui.target.querySelector('.pv-col:nth-child(2) .pv-clip')!.getAttribute('style')).toContain(
    '25px',
  )
  expect(ui.target.querySelectorAll('.page-watermark')).toHaveLength(2)
  expect(ui.target.querySelector('.pv-footnotes')!.textContent).toContain('Rich note')
  expect(ui.target.querySelector('.pv-footnotes span[style*="font-weight"]')).not.toBeNull()
  expect(ui.target.querySelector('.pv-endnotes')!.textContent).toContain('Endnote')
  expect(ui.target.querySelector('.pv-comment-bubble')!.textContent).toContain(
    'Check this\nB: Reply',
  )
  expect(ui.target.querySelector('.pv-comment-leaders path')).not.toBeNull()
})
it('Docs Svelte preview opens with focus on Close, not Export PDF', async () => {
  const ui = await setup()
  expect(document.activeElement?.textContent).toBe(translate('en', 'appClose'))
  ;(document.activeElement as HTMLElement).click()
  expect(ui.exportPdf).not.toHaveBeenCalled()
})
it("the preview shows a running export's progress in its bar and marks Export PDF busy", async () => {
  const ui = await setup()
  const exportButton = ui.target.querySelector<HTMLButtonElement>('.pv-close:not(.pv-dismiss)')!
  expect(exportButton.getAttribute('aria-busy')).toBeNull()
  expect(ui.target.querySelector('.pv-toolbar [role="status"]')).toBeNull()
  ui.props.exportBusy = true
  ui.props.exportStatus = 'Exporting PDF… page 2 of 5'
  await tick()
  expect(exportButton.getAttribute('aria-busy')).toBe('true')
  expect(ui.target.querySelector('.pv-toolbar [role="status"]')!.textContent).toBe(
    'Exporting PDF… page 2 of 5',
  )
  // the button still takes the click: the controller joins the running export
  exportButton.click()
  expect(ui.exportPdf).toHaveBeenCalledOnce()
  // hidden while its export finishes: laid out, not shown
  ui.props.hidden = true
  await tick()
  expect(ui.target.querySelector('.pagination-preview')!.classList).toContain('pv-hidden')
  ui.props.exportBusy = false
  await tick()
  expect(exportButton.getAttribute('aria-busy')).toBeNull()
  expect(ui.target.querySelector('.pv-toolbar [role="status"]')).toBeNull()
})
it('Docs preview renders inherited footnote spacing and superscript runs', async () => {
  const parsed = await parseDocx(
    readFileSync(join(__dirname, 'pagination-corpus/docx/06-with-footnotes.docx')),
  )
  const note = parsed.footnotes[0]
  const ui = await setup({
    pageFootnotesOf: () => [
      [
        {
          ...note,
          no: 1,
          height: 40,
          lineHeightPx: 24,
          spaceBeforePx: 0,
          spaceAfterPx: 160 / 15,
        },
      ],
    ],
  })
  const row = ui.target.querySelector<HTMLElement>('.pv-footnote')!
  expect(row.textContent?.trim()).toBe(note.text)
  const paragraph = row.querySelector<HTMLElement>(':scope > div > span')!
  expect(paragraph.style.display).toBe('block')
  expect(parseFloat(paragraph.style.paddingBottom)).toBeCloseTo((8 * 96) / 72)
  const number = paragraph.querySelector<HTMLElement>('[style*="vertical-align"]')!
  expect(number?.textContent).toBe('1')
  expect(number.style.verticalAlign).toBe('super')
  expect(number.style.fontSize).toBe('0.65em')
})
it('Docs Svelte preview keeps page clones and focus through all 21 languages', async () => {
  const ui = await setup()
  const page = ui.target.querySelector('.pv-page')
  const button = ui.target.querySelector<HTMLButtonElement>('.pv-close')!
  button.focus()
  for (const lang of LANGS) {
    ui.props.lang = lang
    await tick()
    expect(ui.target.querySelector('.pv-title')!.textContent).toBe(
      translate(lang, 'appPaginationPreview'),
    )
    expect(ui.target.querySelector('.pv-page')).toBe(page)
    expect(document.activeElement).toBe(button)
  }
  expect(measureBlocks).toHaveBeenCalledOnce()
  button.click()
  expect(ui.exportPdf).toHaveBeenCalledOnce()
})
it('Docs Svelte preview scopes dynamic rules and releases Escape listeners', async () => {
  const ui = await setup()
  const root = ui.target.querySelector<HTMLElement>('.pagination-preview')!
  expect(root.id).not.toBe('')
  const styles = [...root.querySelectorAll('style')].map((el) => el.textContent).join('')
  expect(styles).toContain(`#${root.id} `)
  ui.props.suppressEscape = true
  await tick()
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  expect(ui.close).not.toHaveBeenCalled()
  ui.props.suppressEscape = false
  await tick()
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true }))
  expect(ui.close).not.toHaveBeenCalled()
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  expect(ui.close).toHaveBeenCalledOnce()
  await ui.dispose()
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  expect(ui.close).toHaveBeenCalledOnce()
})

it('Docs parity blanks omit headers and footers while preserving ten pages', async () => {
  const parsed = await parseDocx(
    readFileSync(join(__dirname, '../../../fixtures/docs/32-page-numbering.docx')),
  )
  const sections = readSections(parsed)
  // Word's eight content pages, before the two automatic parity sheets.
  const raw = [0, 1, 1, 2, 2, 3, 4, 4].map((section, i) => ({
    start: i * 800,
    end: (i + 1) * 800,
    section,
  }))
  // Deliberately empty user pages must retain their strips.
  raw[3].end = raw[3].start
  const pages = insertParityBlanks(raw, sectionGeoms(sections))
  vi.mocked(sliceWithLineSplit).mockReturnValue(pages)
  const pm = source()
  pm.innerHTML = parsed.blocks.map((_, i) => `<p data-idx="${i}">Body ${i}</p>`).join('')
  sections[0].headerRefs.default = 'runningHeader'
  const hfParts = {
    ...parsed.hfParts,
    runningHeader: {
      text: 'Running head',
      hasPageNumber: false,
      paras: [{ runs: [{ text: 'Running head' }] }],
    },
  }
  const ui = await setup({ source: pm, sections, hfParts })
  const sheets = [...ui.target.querySelectorAll<HTMLElement>('.pv-page')]
  expect(sheets).toHaveLength(10)
  expect(pageNumbers(pages, sections)).toEqual([1, 2, 1, 2, 1, 2, 1, 2, 1, 2])
  const holder = createHolder(ui.target.querySelector('.pagination-preview')!)
  try {
    for (const i of [1, 7]) {
      expect(sheets[i].querySelector('.page-hf')).toBeNull()
      const exported = await copySheet(sheets[i], holder)
      expect(exported.querySelector('.page-hf')).toBeNull()
      expect(exported.querySelector('.pv-pageno')).toBeNull()
    }
    expect(sheets[2].querySelector('.page-hf-footer')?.textContent).toContain('i')
    expect(sheets[3].querySelector('.page-hf-footer')?.textContent).toContain('ii')
    expect(sheets[3].querySelector('.page-hf-header')?.textContent).toBe('Running head')
    expect(sheets[9].querySelector('.page-hf-footer')?.textContent).toContain('B')
  } finally {
    holder.remove()
  }
})

it('Docs preview and PDF copies paint the Word fixture page colour on every page', async () => {
  const parsed = await parseDocx(
    readFileSync(join(__dirname, '../../../fixtures/docs/21-page-borders-watermark.docx')),
  )
  const sections = readSections(parsed)
  vi.mocked(sliceWithLineSplit).mockReturnValue([
    { start: 0, end: 800, section: 0 },
    { start: 800, end: 1600, section: 1 },
  ])
  const pm = source()
  pm.innerHTML = parsed.blocks.map((_, i) => `<p data-idx="${i}">Body ${i}</p>`).join('')
  const ui = await setup({ source: pm, sections, pageColor: readPageColor(parsed) })
  const sheets = [...ui.target.querySelectorAll<HTMLElement>('.pv-page')]
  expect(sheets).toHaveLength(2)
  const holder = createHolder(ui.target.querySelector('.pagination-preview')!)
  for (const sheet of sheets) {
    // Word's PDF paints #FBF8EF right to every page edge.
    expect(getComputedStyle(sheet).backgroundColor).toBe('rgb(251, 248, 239)')
    const exported = await copySheet(sheet, holder)
    expect(getComputedStyle(exported).backgroundColor).toBe('rgb(251, 248, 239)')
  }
})

it('Docs preview draws the page picture on every page at its own size', async () => {
  const pagePicture = { src: 'data:image/png;base64,AAAA', widthPx: 163.84 }
  const ui = await setup({ pageColor: 'CCECFF', pagePicture })
  const sheets = [...ui.target.querySelectorAll<HTMLElement>('.pv-page')]
  expect(sheets).toHaveLength(3)
  // a rule for the pages and their copies in the print dialog and the PDF, not a picture each
  const rule = [...ui.target.querySelectorAll('style')].find((style) =>
    style.textContent!.includes('--page-picture:'),
  )!
  expect(rule.textContent).toContain(`.pv-page[data-preview-id="${sheets[0].dataset.previewId}"]`)
  expect(rule.textContent).toContain(`url("${pagePicture.src}")`)
  expect(rule.textContent).toContain('--page-picture-size:163.84px auto')
  expect(ui.target.innerHTML.split(pagePicture.src)).toHaveLength(2)
})

function allowImageCopies() {
  // jsdom has no image decoder; retain the real watermark and page-copy path.
  Object.defineProperty(HTMLImageElement.prototype, 'decode', {
    configurable: true,
    value: async () => {},
  })
  disposers.push(async () => {
    Reflect.deleteProperty(HTMLImageElement.prototype, 'decode')
  })
}

it('ordinary and positional tab leaders fill the gaps on print and PDF sheets', async () => {
  const headerXml = p(
    '<w:pPr><w:tabs><w:tab w:val="left" w:pos="1500" w:leader="hyphen"/></w:tabs></w:pPr>' +
      '<w:r><w:t>A</w:t><w:tab/><w:t>B</w:t><w:ptab w:alignment="right" w:relativeTo="margin" w:leader="dot"/><w:t>C</w:t></w:r>',
  )
  const footerXml = p(
    '<w:r><w:t>D</w:t><w:ptab w:alignment="center" w:relativeTo="margin" w:leader="middleDot"/><w:t>E</w:t><w:ptab w:alignment="right" w:relativeTo="margin" w:leader="underscore"/><w:t>F</w:t></w:r>',
  )
  const bytes = await buildDocx({ bodyXml: p(), headerXml, footerXml })
  const parsed = await parseDocx(bytes)
  expect(await saveDocx(parsed, [{ kind: 'original', docxIndex: 0 }])).toEqual(bytes)
  const state = { sections: readSections(parsed), parsed, edits: {}, links: {} }
  const ui = await setup({ resolveHf: (_, i, kind, variant) => resolveHf(state, i, kind, variant) })
  const page = ui.target.querySelector<HTMLElement>('.pv-page')!
  for (const sheet of [page, await copySheet(page, createHolder(ui.target))]) {
    const leader = (kind: string) =>
      sheet.querySelector<HTMLElement>(`.doc-tab-leader-${kind}`)!.style
    expect(leader('hyphen').width).toBe('calc(93px)')
    expect(leader('dot').left).toBe('107px')
    expect(leader('dot').width).toContain('100% - 7px')
    expect(leader('middleDot').width).toContain('50% - 3.5px')
    expect(leader('underscore').left).toContain('50% + 3.5px')
  }
})

it('INCLUDEPICTURE draws once in the body, header and footer of the print and PDF sheets', async () => {
  allowImageCopies()
  const bytes = await pictureFieldDocx()
  const { editor, save } = await edit(bytes)
  expect(editor.view.dom.querySelectorAll('img')).toHaveLength(1)
  expect((await save()).bytes).toEqual(bytes)
  const parsed = await parseDocx(bytes)
  const state = { sections: readSections(parsed), parsed, edits: {}, links: {} }
  const ui = await setup({
    source: editor.view.dom,
    resolveHf: (_, i, kind, variant) => resolveHf(state, i, kind, variant),
  })
  editor.destroy()
  const page = ui.target.querySelector<HTMLElement>('.pv-page')!
  for (const sheet of [page, await copySheet(page, createHolder(ui.target))]) {
    expect(sheet.querySelectorAll('.pv-content img')).toHaveLength(1)
    expect(sheet.querySelectorAll('.page-hf-header img')).toHaveLength(1)
    expect(sheet.querySelectorAll('.page-hf-footer img')).toHaveLength(1)
  }
})

it('Docs preview and PDF copies extend a text-relative border round the footer', async () => {
  allowImageCopies()
  const parsed = await parseDocx(
    readFileSync(join(__dirname, '../../../fixtures/docs/21-page-borders-watermark.docx')),
  )
  // section 2 of the Word fixture with a footer: its header part serves as one
  const sections = readSections(parsed).map((s, i) =>
    i === 1 ? { ...s, footerRefs: { default: s.headerRefs!.default! } } : s,
  )
  vi.mocked(sliceWithLineSplit).mockReturnValue([
    { start: 0, end: 800, section: 0 },
    { start: 800, end: 1600, section: 1 },
  ])
  const pm = source()
  pm.innerHTML = parsed.blocks.map((_, i) => `<p data-idx="${i}">Body ${i}</p>`).join('')
  const ui = await setup({ source: pm, sections, hfParts: parsed.hfParts ?? {} })
  const sheets = [...ui.target.querySelectorAll<HTMLElement>('.pv-page')]
  const holder = createHolder(ui.target.querySelector('.pagination-preview')!)
  for (const sheet of [sheets[1], await copySheet(sheets[1], holder)]) {
    const border = sheet.querySelector<HTMLElement>('.pv-page-border')!
    // the bottom mirrors the header side: footer distance 35.4 pt less the same
    // 4 pt space and stroke (62.06 pt edge for the 72 pt margin without a footer)
    expect(Math.abs(Number.parseFloat(border.style.bottom) * 0.75 - (35.4 - 9.936))).toBeLessThan(
      0.3,
    )
  }
})

it('Docs preview and PDF copies place the Word fixture text-relative border outside the header and body', async () => {
  allowImageCopies()
  const parsed = await parseDocx(
    readFileSync(join(__dirname, '../../../fixtures/docs/21-page-borders-watermark.docx')),
  )
  const sections = readSections(parsed)
  vi.mocked(sliceWithLineSplit).mockReturnValue([
    { start: 0, end: 800, section: 0 },
    { start: 800, end: 1600, section: 1 },
  ])
  const pm = source()
  pm.innerHTML = parsed.blocks.map((_, i) => `<p data-idx="${i}">Body ${i}</p>`).join('')
  const ui = await setup({ source: pm, sections, hfParts: parsed.hfParts ?? {} })
  const sheets = [...ui.target.querySelectorAll<HTMLElement>('.pv-page')]
  const holder = createHolder(ui.target.querySelector('.pagination-preview')!)
  for (const sheet of [sheets[1], await copySheet(sheets[1], holder)]) {
    const border = sheet.querySelector<HTMLElement>('.pv-page-border')!
    // Word PDF outer edges, in points; allow the existing CSS stroke approximation.
    for (const [side, points] of [
      ['top', 25.56],
      ['left', 67.104],
      ['right', 66.98],
      ['bottom', 62.064],
    ] as const)
      expect(Math.abs(Number.parseFloat(border.style[side]) * 0.75 - points)).toBeLessThan(0.3)
    expect(border.style.borderTopStyle).toBe('double')
    expect(border.style.borderLeftColor).toBe('rgb(197, 90, 17)')
    // The page-edge border of section 1 remains 24 pt from the paper edge.
    expect(sheets[0].querySelector<HTMLElement>('.pv-page-border')!.style.top).toBe('32px')
  }
})
