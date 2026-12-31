// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A living picture in an exported page (docs/spec/living-photo.md, 5): the runtime only where
// one plays, its photo and masks as files the markup names, and the part of the photo shown.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LivingPlan, LivingRuntime } from '@gladoffice/living-photo'
import { createDocument, createImage } from '../../utils/factory'
import type { ArtboardDocument, ImageElement } from '../../types'

vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: false,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
  FEATURE_LIVING: true,
}))

const { exportHtml, exportHtmlFiles } = await import('./bundle')
const { livingOnPage } = await import('./living')

const PNG = 'data:image/png;base64,'
const PHOTO = PNG + btoa('photo')
const MASKS = PNG + btoa('masks')

const living = (over: Partial<ImageElement> = {}) =>
  createImage({
    id: 'p',
    src: PHOTO,
    naturalAspect: 4 / 3,
    living: { v: 1, seed: 7, layers: [{ kind: 'glow', amount: 1 }], masks: MASKS },
    animation: { effect: 'living-photo', trigger: 'loop', duration: 15000, delay: 0, order: 0 },
    ...over,
  })

function doc(el: ImageElement): ArtboardDocument {
  const d = createDocument({ width: 800, height: 450 })
  d.pages[0]!.elements = [el]
  return d
}

const page = (files: Map<string, string | Uint8Array>) => String(files.get('index.html'))

afterEach(() => vi.restoreAllMocks())

describe('living pictures in the HTML export', () => {
  it('a page with a living picture carries the live runtime once; one without carries none', async () => {
    const html = page(await exportHtmlFiles(doc(living()), 'deck'))
    expect(html.split('var motionLiving = ').length - 1).toBe(1)
    const plain = page(await exportHtmlFiles(doc(living({ animation: undefined })), 'deck'))
    expect(plain).not.toContain('var motionLiving = ')
  })

  it('the photo and the masks are files the markup names, not data in the timeline', async () => {
    const files = await exportHtmlFiles(doc(living()), 'deck')
    const html = page(files)
    const text = (path: string) => new TextDecoder().decode(files.get(path) as Uint8Array)
    const box = new DOMParser().parseFromString(html, 'text/html').querySelector('[data-living]')!
    const own = [...box.querySelectorAll('img')]
    expect(own).toHaveLength(1)
    expect(own[0]!.style.display).toBe('none')
    expect(text(own[0]!.getAttribute('src')!)).toBe('masks')
    expect(text(box.parentElement!.querySelector('img')!.getAttribute('src')!)).toBe('photo')
    expect(html).not.toContain(MASKS)
    expect(html).not.toContain(PHOTO)
  })

  it('a single file holds the photo and the masks inline', async () => {
    const html = await (await exportHtml(doc(living()), 'deck')).text()
    const box = new DOMParser().parseFromString(html, 'text/html').querySelector('[data-living]')!
    expect(box.querySelector('img')!.getAttribute('src')).toBe(MASKS)
    expect(box.parentElement!.querySelector('img')!.getAttribute('src')).toBe(PHOTO)
  })

  it('the live part of the photo follows a box the page fits it to', () => {
    const at = document.createElement('div')
    at.innerHTML = '<img><div data-living></div>'
    const photo = at.querySelector('img')!
    const size = { naturalWidth: 400, naturalHeight: 300, offsetWidth: 300, offsetHeight: 300 }
    for (const [key, value] of Object.entries(size))
      Object.defineProperty(photo, key, { value, configurable: true })
    vi.spyOn(globalThis, 'getComputedStyle').mockReturnValue({
      objectFit: 'cover',
      objectPosition: '50% 50%',
    } as CSSStyleDeclaration)
    let plan: LivingPlan | undefined
    const mount: LivingRuntime['mount'] = (_box, own) => ((plan = own), { a: [], u: () => {} })
    const start = { src: '', cr: [0, 0, 1, 1], hz: 0.5, sun: null, d: 15000, st: 0, sd: 1, l: {} }
    const live = livingOnPage({ mount } as LivingRuntime).mount(
      at.querySelector<HTMLElement>('[data-living]')!,
      start as LivingPlan,
      0,
      false,
    )
    expect(plan!.cr).toEqual([0.125, 0, 0.75, 1])
    Object.defineProperty(photo, 'offsetWidth', { value: 400 })
    window.dispatchEvent(new Event('resize'))
    expect(plan!.cr).toEqual([0, 0, 1, 1])
    live.u()
  })
})
