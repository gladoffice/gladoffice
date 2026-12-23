// SPDX-License-Identifier: Apache-2.0
// The grid redraws once a font it measured has loaded (docs/spec/fonts.md, Sheets).
import { describe, expect, it, vi } from 'vitest'
import { forgetMeasurements, installFontLoadRedraw } from '../src/renderer/font-load-redraw'

type Measures = Map<string, Map<string, unknown>>

const measures = (...fonts: string[]): Measures =>
  new Map(fonts.map((font) => [font, new Map([['A', { width: 7 }]])]))

/** A `document.fonts` stand-in as WebKit has it: `loading`, then `ready`, never `loadingdone`. */
function fontSet(...before: string[]) {
  const face = (family: string) => ({ family, status: 'loaded' })
  const faces = before.map(face)
  const set = Object.assign(new EventTarget(), {
    status: 'loaded',
    ready: Promise.resolve(),
    [Symbol.iterator]: () => faces[Symbol.iterator](),
  })
  return {
    set: set as unknown as FontFaceSet,
    loaded(...families: string[]) {
      const added = families.map((family) => ({ family, status: 'loading' }))
      faces.push(...added)
      set.status = 'loading'
      set.ready = Promise.resolve().then(() => {
        for (const one of [set, ...added]) one.status = 'loaded'
      })
      set.dispatchEvent(new Event('loading'))
    },
  }
}

describe('Univer measurements per font', () => {
  it('drops the measurements whose font string names the family first', () => {
    const cache = measures(
      'normal normal 11pt Pacifico, Noto Sans ',
      'italic bold 14pt "Open Sans", Noto Sans ',
      'normal normal 11pt Calibri, Noto Sans ',
      'normal normal 11pt PacificoX, Noto Sans ',
    )
    expect(forgetMeasurements(new Set(['Pacifico', 'Open Sans']), cache)).toBe(true)
    expect([...cache.keys()]).toEqual([
      'normal normal 11pt Calibri, Noto Sans ',
      'normal normal 11pt PacificoX, Noto Sans ',
    ])
    expect(forgetMeasurements(new Set(['Inter']), cache)).toBe(false)
  })
})

describe('font load redraw', () => {
  it('Sheets redraws cells in a GladOffice font once it has loaded', async () => {
    const fonts = fontSet()
    const cache = measures('normal normal 11pt Pacifico, Noto Sans ')
    const redraw = vi.fn()
    const dispose = installFontLoadRedraw(redraw, fonts.set, () => cache)
    // the face the grid measured while it was still loading
    fonts.loaded('"Pacifico"')
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(cache.size).toBe(0)
    expect(redraw).toHaveBeenCalledTimes(1)
    dispose()
  })

  it('a font already loading when the grid starts to listen redraws it too', async () => {
    const fonts = fontSet()
    const cache = measures('normal normal 11pt Pacifico, Noto Sans ')
    const redraw = vi.fn()
    fonts.loaded('Pacifico')
    const dispose = installFontLoadRedraw(redraw, fonts.set, () => cache)
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(cache.size).toBe(0)
    expect(redraw).toHaveBeenCalledTimes(1)
    dispose()
  })

  it('a grid alias loaded on a later use redraws the cells in its family, a canvas-scoped one too', async () => {
    const fonts = fontSet()
    const cache = measures('normal normal 11pt Cambria, x', 'normal normal 11pt "Segoe UI", x')
    const redraw = vi.fn()
    const dispose = installFontLoadRedraw(redraw, fonts.set, () => cache)
    fonts.loaded('Cambria', '"__cell-scope Segoe UI"')
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(cache.size).toBe(0)
    expect(redraw).toHaveBeenCalledTimes(1)
    dispose()
  })

  it('a Chinese, Japanese, Korean or Arabic face that arrives late redraws cells in any font', async () => {
    for (const family of ['"Noto Sans CJK GO"', 'Noto Sans Arabic']) {
      const fonts = fontSet()
      const cache = measures('normal normal 11pt Calibri, Noto Sans ')
      const redraw = vi.fn()
      const dispose = installFontLoadRedraw(redraw, fonts.set, () => cache)
      fonts.loaded(family)
      await new Promise((resolve) => setTimeout(resolve, 40))
      expect(cache.size).toBe(0)
      expect(redraw).toHaveBeenCalledTimes(1)
      dispose()
    }
  })

  it('a font the grid never measured (a picker preview) redraws nothing', async () => {
    // Calibri was there from the start: a later load does not count it again
    const fonts = fontSet('Calibri')
    const cache = measures('normal normal 11pt Calibri, Noto Sans ')
    const redraw = vi.fn()
    const dispose = installFontLoadRedraw(redraw, fonts.set, () => cache)
    fonts.loaded('Lobster', 'Inter')
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(cache.size).toBe(1)
    expect(redraw).not.toHaveBeenCalled()
    dispose()
  })

  it('loads arriving together redraw once, and none after dispose', async () => {
    const fonts = fontSet()
    const cache = measures('normal normal 11pt Pacifico, x', 'normal normal 11pt Lobster, x')
    const redraw = vi.fn()
    const dispose = installFontLoadRedraw(redraw, fonts.set, () => cache)
    fonts.loaded('Pacifico')
    fonts.loaded('Lobster')
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(redraw).toHaveBeenCalledTimes(1)
    dispose()
    cache.set('normal normal 11pt Pacifico, x', new Map())
    fonts.loaded('Pacifico')
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(redraw).toHaveBeenCalledTimes(1)
  })
})
