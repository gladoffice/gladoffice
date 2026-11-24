// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createText } from '../../utils/factory'
import type { GroupElement } from '../../types'
import { storedMeasure } from './measure'
import { clampPreview, presetsFor, preview, previewLayout } from './preview.svelte'

const site = () => ({ ...createDocument({ width: 1440, height: 1024 }), kind: 'site' as const })

afterEach(() => preview.reset())

describe('preview width', () => {
  it('the preview width clamps to 320–1920 and names its breakpoint', () => {
    expect(clampPreview(100)).toBe(320)
    expect(clampPreview(5000)).toBe(1920)
    expect(clampPreview(767.6)).toBe(768)
    editor.loadDoc(site())
    expect(preview.bp).toBe('desktop')
    preview.set(presetsFor('site', 1440)[2]!.width)
    expect([preview.width, preview.bp, preview.active]).toEqual([768, 'tablet', true])
    preview.set(200)
    expect([preview.width, preview.bp]).toEqual([320, 'phone'])
    preview.set(1200)
    expect([preview.width, preview.bp, preview.active]).toEqual([1200, 'desktop', true])
    // the document's own width is no preview
    preview.set(1440)
    expect(preview.active).toBe(false)
  })

  it('an app offers its phone sizes and a tablet, whose override starts at 600 px', () => {
    editor.loadDoc({ ...createDocument({ width: 390, height: 844 }), kind: 'app' })
    expect(preview.presets.map((p) => p.width)).toEqual([360, 390, 430, 768])
    preview.set(360)
    expect([preview.active, preview.bp]).toEqual([true, 'desktop'])
    preview.set(768)
    expect(preview.bp).toBe('tablet')
  })

  it("the design height is the preset's at the document's width", () => {
    editor.loadDoc(site())
    expect(preview.designHeight).toBe(900)
    editor.loadDoc({ ...createDocument({ width: 390, height: 2000 }), kind: 'app' })
    expect(preview.designHeight).toBe(844)
    // no preset at the document's width: the desktop's
    editor.loadDoc({ ...createDocument({ width: 1200, height: 2000 }), kind: 'site' })
    expect(preview.designHeight).toBe(900)
  })

  it('a switch button keeps the zoom', () => {
    editor.loadDoc(site())
    editor.zoom = 0.37
    preview.show(768, 1024)
    expect([preview.width, preview.height, editor.zoom]).toEqual([768, 1024, 0.37])
  })

  it('is offered for websites and apps only', () => {
    editor.loadDoc(createDocument({ width: 1080, height: 1080 }))
    preview.set(768)
    expect(preview.offered).toBe(false)
    expect(preview.active).toBe(false)
    expect(preview.bp).toBe('desktop')
  })
})

describe('a right-to-left page at a preview width', () => {
  it('the preview lays out a right-to-left row right to left', () => {
    const doc = site()
    const say = (id: string, text: string) =>
      createText({
        id,
        x: 0,
        y: 0,
        width: 200,
        height: 40,
        text,
        autoHeight: false,
        layout: { width: 'fixed', height: 'fixed' },
      })
    const row: GroupElement = {
      id: 'row',
      type: 'group',
      x: 0,
      y: 0,
      width: 1440,
      height: 40,
      rotation: 0,
      opacity: 1,
      children: [say('a', 'مرحبا بكم في موقعنا'), say('b', 'نحن نخبز الخبز كل صباح')],
      autoLayout: {
        direction: 'row',
        gap: 10,
        padding: { t: 0, r: 0, b: 0, l: 0 },
        align: 'start',
        justify: 'start',
      },
      layout: { width: 'fill', height: 'hug' },
    }
    const page = {
      ...doc.pages[0]!,
      autoLayout: {
        direction: 'column' as const,
        gap: 0,
        padding: { t: 0, r: 0, b: 0, l: 0 },
        align: 'start' as const,
        justify: 'start' as const,
      },
      elements: [row],
    }
    const { boxes } = previewLayout({ ...doc, pages: [page] }, page, 768, storedMeasure, 'site')
    // the first child starts at the right edge, the second follows to its left
    expect(boxes.get('a')!.x).toBe(768 - 200)
    expect(boxes.get('b')!.x).toBe(768 - 200 - 10 - 200)
  })
})

it("a website's switch starts with the window's own size", () => {
  const [screen, desktop] = presetsFor('site', 1440, { width: 1680, height: 1000 })
  expect(screen).toMatchObject({
    label: 'Fit to screen',
    icon: 'screen',
    width: 1680,
    height: 1000,
  })
  expect(desktop!.width).toBe(1440)
  expect(presetsFor('site', 1440, { width: 2560, height: 3000 })[0]).toMatchObject({
    width: 1920,
    height: 2400,
  })
  expect(presetsFor('app', 390, { width: 1680, height: 1000 }).map((p) => p.icon)).not.toContain(
    'screen',
  )
})
