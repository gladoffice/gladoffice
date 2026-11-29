// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Device fonts in Design, Website & App and Slides (docs/spec/fonts.md, Rendering and saving).
import { resetDeviceFonts } from '@gladoffice/fonts'
import { needsFontNotice } from '@gladoffice/fonts/substitution'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createText } from '../utils/factory'
import { deckFontSubstitutions, ensureFont, retryDocumentFonts, retryRule } from './loader'
import {
  confirmExportFonts,
  finishDialog,
  overlays,
  closeOverlays,
} from '../components/overlays.svelte'

/** A FontFace whose `local()` source loads only for the installed names. */
function installedFonts(...names: string[]) {
  class Face {
    constructor(
      readonly family: string,
      readonly source: string,
    ) {}
    load() {
      return names.some((n) => this.source === `local(${JSON.stringify(n)})`)
        ? Promise.resolve(this)
        : Promise.reject(new Error('not installed'))
    }
  }
  vi.stubGlobal('FontFace', Face)
}

afterEach(() => {
  vi.restoreAllMocks()
  closeOverlays()
  Reflect.deleteProperty(document, 'fonts')
  vi.unstubAllGlobals()
  resetDeviceFonts()
  document.head.querySelectorAll('style[data-gladoffice-fonts]').forEach((s) => s.remove())
})

const doc = (...families: string[]) => ({
  pages: [
    {
      id: 'p',
      background: '#fff',
      elements: families.map((fontFamily) => createText({ text: 'a', fontFamily })),
    },
  ],
})

describe('device fonts', () => {
  it('an installed family draws in its device face and is not reported missing', async () => {
    installedFonts('Segoe UI', 'Calibri')
    expect(
      await deckFontSubstitutions(doc('Segoe UI', 'Aptos', 'Inter', 'Calibri', 'Cambria')),
    ).toEqual([
      { family: 'Aptos', face: null, sameWidths: false },
      { family: 'Cambria', face: 'Caladea', sameWidths: true },
    ])
    // Calibri Light is drawn in Carlito like Calibri: same widths, no notice (owner decision, 2026-11-29)
    const light = await deckFontSubstitutions(doc('Calibri Light'))
    expect(light).toEqual([{ family: 'Calibri Light', face: 'Carlito', sameWidths: true }])
    expect(needsFontNotice(light)).toBe(false)
    // an installed Office family is not declared over with its metric-compatible face
    await ensureFont('Calibri')
    await ensureFont('Cambria')
    const css = [...document.querySelectorAll('style[data-gladoffice-fonts]')]
      .map((s) => s.textContent)
      .join('\n')
    expect(css).not.toContain('font-family:"Calibri"')
    expect(css).toContain('font-family:"Cambria"')
  })
})

/** CSSOM is real; this stands in for the browser's font downloads and FontFaceSet. */
function failedFaces(recovered: boolean) {
  const face = (family: string, status: FontFaceLoadStatus, unicodeRange = 'U+0-10FFFF') => ({
    family,
    status,
    unicodeRange,
    weight: '400',
    style: 'normal',
    stretch: 'normal',
    load: vi.fn(),
  })
  const failed = face('Lora', 'error')
  const loaded = face('Inter', 'loaded')
  const unused = face('Unused', 'error')
  const otherWeight = { ...face('Lora', 'loaded'), weight: '700' }
  const replacement = face('Lora', 'unloaded')
  replacement.load.mockImplementation(async () => {
    replacement.status = recovered ? 'loaded' : 'error'
    if (!recovered) throw new Error('connection lost')
    return replacement
  })
  const fonts = Object.assign(new Set([failed, loaded, unused, otherWeight]), {
    ready: Promise.resolve(),
  })
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts })
  const style = document.createElement('style')
  style.dataset.gladofficeFonts = ''
  style.textContent =
    '@font-face{font-family:Lora;font-weight:400;src:url("/lora.woff2")}@font-face{font-family:Inter;font-weight:400;src:url("/inter.woff2")}@font-face{font-family:Unused;font-weight:400;src:url("/unused.woff2")}@font-face{font-family:Lora;font-weight:700;src:url("/lora-cyrillic.woff2")}'
  document.head.append(style)
  const sheet = style.sheet!
  const insert = sheet.insertRule.bind(sheet)
  const inserted = vi.spyOn(sheet, 'insertRule').mockImplementation((rule, index) => {
    const result = insert(rule, index)
    fonts.delete(failed)
    fonts.add(replacement)
    return result
  })
  return { fonts, failed, loaded, unused, otherWeight, replacement, inserted }
}

describe('export fonts', () => {
  it('export retries only failed faces used by the document', async () => {
    const { fonts, failed, loaded, unused, otherWeight, replacement, inserted } = failedFaces(true)
    expect(await retryDocumentFonts(doc('Lora', 'Inter'))).toEqual([])
    expect(inserted).toHaveBeenCalledTimes(1)
    // a src of its own, so a browser that keeps one face per identical rule (Firefox)
    // makes a new face; the fragment changes no request (jsdom drops src from cssText)
    const rule =
      '@font-face { font-family: Lora; src: url("/lora.woff2") format("woff2"), url("/lora.woff#retry-1"); }'
    expect(retryRule(rule, 2)).toBe(
      '@font-face { font-family: Lora; src: url("/lora.woff2#retry-2") format("woff2"), url("/lora.woff#retry-2"); }',
    )
    expect(replacement.load).toHaveBeenCalledOnce()
    expect(fonts.has(failed)).toBe(false)
    expect(fonts.has(loaded)).toBe(true)
    expect(fonts.has(unused)).toBe(true)
    expect(fonts.has(otherWeight)).toBe(true)
  })

  it('failed fonts require a choice before exporting with fallbacks', async () => {
    failedFaces(false)
    const cancelled = confirmExportFonts(doc('Lora'))
    await vi.waitFor(() => expect(overlays.dialog?.message).toContain('Lora'))
    expect(overlays.dialog?.message).toContain('Check your connection')
    finishDialog('cancel')
    expect(await cancelled).toBe(false)
    const accepted = confirmExportFonts(doc('Lora'))
    await vi.waitFor(() => expect(overlays.dialog).not.toBeNull())
    finishDialog('export')
    expect(await accepted).toBe(true)
  })
})
