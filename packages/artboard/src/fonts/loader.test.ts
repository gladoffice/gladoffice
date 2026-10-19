// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Device fonts in Design, Website & App and Slides (docs/spec/fonts.md, Rendering and saving).
import { resetDeviceFonts } from '@gladoffice/fonts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createText } from '../utils/factory'
import { ensureFont, unavailableFamilies } from './loader'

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
    expect(await unavailableFamilies(doc('Segoe UI', 'Aptos', 'Inter', 'Calibri'))).toEqual([
      'Aptos',
    ])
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
