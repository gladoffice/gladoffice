// SPDX-License-Identifier: Apache-2.0
// docs/spec/fonts.md, Font substitution notice (Sheets)
import { resetDeviceFonts } from '@gladoffice/fonts/device'
import { afterEach, expect, it, vi } from 'vitest'
import { cellFontReport } from '../src/renderer/font-report'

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
})

it('Sheets reports cell fonts against its alias table', async () => {
  installedFonts('Hiragino Sans', 'Segoe UI')
  expect(
    await cellFontReport([
      'Calibri',
      'MS PGothic',
      'Dosis',
      'Foo Sans',
      'Lato',
      'Segoe UI',
      'Arial',
      'Calibri',
    ]),
  ).toEqual([
    // the bundled Carlito stands in for Dosis; the installed Hiragino for MS PGothic
    { family: 'Dosis', face: 'Carlito', sameWidths: false },
    { family: 'Foo Sans', face: null, sameWidths: false },
    { family: 'MS PGothic', face: 'Hiragino Sans', sameWidths: false },
    { family: 'Arial', face: 'Liberation Sans', sameWidths: true },
    { family: 'Calibri', face: 'Carlito', sameWidths: true },
  ])
  // a GladOffice font and an installed one draw themselves; no names, no report
  expect(await cellFontReport(['Lato', 'Segoe UI', ''])).toEqual([])
})
