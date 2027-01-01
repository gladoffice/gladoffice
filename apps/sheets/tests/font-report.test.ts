// SPDX-License-Identifier: Apache-2.0
// docs/spec/fonts.md, Font substitution notice (Sheets)
import { resetDeviceFonts } from '@gladoffice/fonts/device'
import { needsFontNotice, replacedFonts } from '@gladoffice/fonts/substitution'
import { afterEach, expect, it, vi } from 'vitest'
import {
  cellFontReport,
  cellFontState,
  confirmReplacedCellFonts,
} from '../src/renderer/font-report'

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

it('Calibri Light draws in Carlito like Calibri and needs no notice', async () => {
  // owner decision, 2026-11-29: a workbook's Title style (Calibri Light) is not a different look
  installedFonts('Segoe UI')
  const report = await cellFontReport(['Calibri Light', 'Calibri'])
  expect(report).toEqual([
    { family: 'Calibri', face: 'Carlito', sameWidths: true },
    { family: 'Calibri Light', face: 'Carlito', sameWidths: true },
  ])
  expect(needsFontNotice(report)).toBe(false)
})

it('an installed Calibri Light draws itself', async () => {
  installedFonts('Calibri Light')
  expect(await cellFontReport(['Calibri Light'])).toEqual([])
})

it('Save As names the cell fonts that will be replaced with the face the alias table draws', async () => {
  // docs/spec/font-embedding.md, 10
  installedFonts('Hiragino Sans', 'Segoe UI')
  const state = await cellFontState(['Calibri', 'MS PGothic', 'Foo Sans', 'Lato', 'Segoe UI'])
  expect(replacedFonts(state.rows)).toEqual([
    { family: 'MS PGothic', face: 'Hiragino Sans' },
    { family: 'Foo Sans', face: null },
  ])
  expect(state.setting.embed).toBe(false)
})

it("Sheets' Export PDF asks before writing when cell fonts will be replaced", async () => {
  installedFonts('Hiragino Sans')
  const ask = vi.fn(async (_fonts: string, _families: string[]) => false)
  expect(await confirmReplacedCellFonts(['Calibri', 'Foo Sans'], ask, 'similar')).toBe(false)
  expect(ask).toHaveBeenCalledExactlyOnceWith('Foo Sans → similar', ['Foo Sans'])
  // Export HTML asks the same, without counting fonts the browser will not hand over
  ask.mockClear()
  expect(await confirmReplacedCellFonts(['Foo Sans'], ask, 'similar', false)).toBe(false)
  expect(ask).toHaveBeenCalledExactlyOnceWith('Foo Sans → similar', ['Foo Sans'])
  // every font draws itself: no question
  ask.mockClear()
  expect(await confirmReplacedCellFonts(['Calibri'], ask, 'similar')).toBe(true)
  expect(ask).not.toHaveBeenCalled()
  // a failing check never stops the export
  vi.stubGlobal('FontFace', undefined)
  const broken = {
    [Symbol.iterator]: () => {
      throw new Error('broken')
    },
  }
  expect(await confirmReplacedCellFonts(broken, ask, 'similar')).toBe(true)
  expect(ask).not.toHaveBeenCalled()
})
