// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, screen } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { describe, expect, it, vi } from 'vitest'
import { strToU8, strFromU8, zipSync, unzipSync } from 'fflate'
import { importPptx, savePptxOnto } from '@gladoffice/pptx-artboard'
import { sameBytes } from '@gladoffice/platform/same-bytes'
import type { TextElement } from '../src/types'
import { editor } from '../src/store/editorStore.svelte'
import { ui } from '../src/components/uiState.svelte'
import ContextToolbar from '../src/components/toolbar/ContextToolbar.svelte'
import AnimatePanel from '../src/components/panels/AnimatePanel.svelte'
import ChartDataDialog from '../src/components/toolbar/ChartDataDialog.svelte'
import HeaderFooterDialog from '../src/components/dialogs/HeaderFooterDialog.svelte'
import ResizeDialog from '../src/components/dialogs/ResizeDialog.svelte'
import CropOverlay from '../src/components/canvas/CropOverlay.svelte'
import { writeGlad } from '../src/export/glad-codec'
import { clearToast, lastToast } from '../dev/src/toasts'
import { settled } from './animate-panel'

vi.mock('../src/components/config', () => ({ getEditorConfig: () => ({}) }))

async function open(file: string, page: number, kind: 'deck' | 'design' = 'deck') {
  clearToast()
  let bytes = new Uint8Array(
    readFileSync(resolve(import.meta.dirname, '../../../fixtures/slides', file + '.pptx')),
  )
  if (file === '01-masters-layouts') {
    const parts = unzipSync(bytes)
    parts['ppt/slides/_rels/slide2.xml.rels'] = parts['ppt/slides/_rels/slide1.xml.rels']!
    bytes = zipSync(parts)
  }
  if (file === pictures) {
    const parts = unzipSync(bytes)
    const slide = 'ppt/slides/slide5.xml'
    parts[slide] = strToU8(
      strFromU8(parts[slide]!)
        .replace('<a:xfrm>', '<a:xfrm rot="742581">')
        .replace(
          '<a:blip r:embed="rId2"/>',
          '<a:blip r:embed="rId2"><a:alphaModFix amt="75210"/></a:blip><a:srcRect l="12340"/>',
        )
        .replace('prst="rect"', 'prst="roundRect"')
        .replace('<a:rPr sz="1200">', '<a:rPr sz="1200" spc="123">')
        .replace(
          '<a:srgbClr val="EAF4F3"/>',
          '<a:schemeClr val="accent1"><a:tint val="37500"/></a:schemeClr>',
        )
        .replace(
          '</a:gradFill><a:ln><a:noFill/>',
          '</a:gradFill><a:ln w="19632"><a:solidFill><a:schemeClr val="accent2"/></a:solidFill>',
        ),
    )
    bytes = zipSync(parts)
  }
  const { doc, source } = await importPptx(bytes)
  doc.kind = kind
  const snapshot = structuredClone(doc)
  editor.loadDoc(doc)
  editor.setPageIndex(page - 1)
  return async () => {
    expect(editor.canUndo).toBe(false)
    expect(editor.dirty).toBe(false)
    if (kind === 'design')
      expect(sameBytes(await writeGlad(editor.doc), await writeGlad(snapshot))).toBe(true)
    else {
      const saved = await savePptxOnto(editor.doc, { bytes, source, snapshot })
      expect(sameBytes(bytes, saved.bytes)).toBe(true)
    }
    expect(lastToast()).toBeNull()
  }
}
const press = (id: string) =>
  fireEvent.click(document.querySelector(`button[data-command="${id}"]`)!)
async function leave(selector: string) {
  const inputs = document.querySelectorAll<HTMLInputElement>(selector)
  expect(inputs.length, selector).toBeGreaterThan(0)
  for (const input of inputs) {
    input.focus()
    await fireEvent.keyDown(input, { key: 'Enter' })
    input.blur()
  }
}
const pictures = '07-images-crop-rotate-mask'
describe('untouched inspector fields', () => {
  it.each(['deck', 'design'] as const)('%s', async (kind) => {
    const check = await open(pictures, 5, kind)
    const els = editor.page.elements
    editor.select([els[1]!.id])
    render(ContextToolbar)
    await press('toolbar.context.Position')
    await leave('.transform-grid input, input[data-command="toolbar.image.Radius"]')
    await press('toolbar.context.Opacity')
    await leave('input[data-command="toolbar.context.Opacity"]')
    await press('toolbar.effects.Effects')
    await leave('.section-body input[type=range]')
    await press('toolbar.image.Crop')
    render(CropOverlay)
    await leave('input[data-command="canvas.crop.Zoom"]')
    await press('canvas.crop.Done')
    editor.select([els[5]!.id])
    flushSync()
    await press('toolbar.shape.Border')
    await leave('[data-outline-width] input')
    await press('picker.color.Fill color')
    await settled()
    await leave('.gradient-bar ~ .slider-row input')
    editor.select([els[0]!.id, els[2]!.id])
    flushSync()
    await fireEvent.click(screen.getByRole('button', { name: 'Line height & letter spacing' }))
    await leave('input[data-command="toolbar.text.Line height"]')
    await leave('input[data-command="toolbar.text.Letter spacing"]')
    await check()
  })

  it('an address typed again goes to every selected element', async () => {
    await open('10-notes-sections-links', 2)
    const els = editor.page.elements
    editor.select([els[3]!.id, els[0]!.id])
    render(ContextToolbar)
    await press('toolbar.link.Link')
    const field = document.querySelector<HTMLInputElement>('input.url')!
    const address = field.value
    for (const value of ['', address]) {
      field.value = value
      field.dispatchEvent(new Event('input', { bubbles: true }))
    }
    await press('toolbar.link.Apply')
    const now = editor.page.elements.filter((e) => [els[3]!.id, els[0]!.id].includes(e.id))
    expect(now.map((e) => e.link)).toEqual([{ url: address }, { url: address }])
    // what Undo brings back stays when the address is only shown again
    editor.undo()
    flushSync()
    await press('toolbar.link.Apply')
    expect(editor.page.elements.find((e) => e.id === els[0]!.id)!.link).toBeUndefined()
  })
})
describe('untouched slide settings', () => {
  it.each([
    ['footer', '01-masters-layouts', 2],
    ['size', '01-masters-layouts', 2],
    ['background', '01-masters-layouts', 2],
    ['table', '04-tables', 3],
    ['chart', '05-charts', 1],
    ['motion', '09-transitions-animations', 2],
    ['mixed links', '10-notes-sections-links', 2],
    ['text link', '10-notes-sections-links', 6],
  ] as const)('%s', async (panel, file, page) => {
    const check = await open(file, page)
    const els = editor.page.elements
    const el = els[1]!
    switch (panel) {
      case 'footer':
        editor.setPageIndex(2)
        ui.dialog = 'footer'
        render(HeaderFooterDialog)
        await fireEvent.click(screen.getByRole('switch', { name: "Don't show on title slide" }))
        await fireEvent.click(screen.getByText('Apply'))
        editor.setPageIndex(1)
        ui.dialog = 'footer'
        flushSync()
        await fireEvent.click(screen.getByText('Apply'))
        break
      case 'size':
        ui.dialog = 'resize'
        render(ResizeDialog)
        await leave('input[data-unit="px"]')
        await press('dialog.resize.Resize')
        break
      case 'background':
        render(ContextToolbar)
        await press('toolbar.page.Format background')
        await fireEvent.keyDown(document.querySelector('[data-background-panel]')!, {
          key: 'Escape',
        })
        await press('picker.color.Page background color')
        await settled()
        await leave('.gradient-bar ~ .slider-row input')
        break
      case 'table':
        editor.select([el.id])
        render(ContextToolbar)
        await leave('input[aria-label="Line weight"]')
        break
      case 'chart':
        render(ChartDataDialog, {
          el: els.find((e) => e.type === 'chart')!,
          open: true,
          onClose: () => {},
        })
        await leave('input[data-value="0:0"]')
        await press('dialog.chart-data.Apply')
        break
      case 'motion':
        render(AnimatePanel)
        await settled()
        await leave('input[data-command="panel.animate.transition.Duration"], .advance-input')
        editor.select([el.id])
        await settled()
        await leave('.timing input')
        break
      case 'mixed links':
      case 'text link':
        if (panel === 'mixed links') editor.select([els[3]!.id, els[4]!.id])
        else {
          editor.select([el.id])
          editor.startTextEdit(el.id)
          const start = (el as TextElement).text.indexOf('online help')
          editor.textSelection = { id: el.id, start, end: start + 11 }
        }
        render(ContextToolbar)
        await press('toolbar.link.Link')
        expect(document.querySelector<HTMLInputElement>('input.url')!.value).toContain('https://')
        await leave('input.url')
        break
    }
    await check()
  })
})
