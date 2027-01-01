// SPDX-License-Identifier: Apache-2.0
// Trace image › Keep text as text (docs/spec/svg-editor.md): the lines over a trace.
import { expect, it } from 'vitest'
import { DEFAULTS, keptText, toSvg, withTexts, type TracedText, type TraceResult } from '../src'

const result: TraceResult = { width: 100, height: 50, palette: [], shapes: [], background: -1 }
const text: TracedText = {
  text: 'Hi',
  family: 'Lato',
  weight: 400,
  size: 40,
  color: '#20407a',
  x: 20,
  y: 60,
  rotation: -90,
  outline: [[0, 0, 0.5, 0, 0.5, -0.5]],
}

it('kept text is scaled to the size the picture was traced at and previewed as its outline', () => {
  const traced = withTexts(result, { texts: [text], size: { width: 200, height: 100 } }, DEFAULTS)
  expect(traced.texts).toEqual([{ ...text, x: 10, y: 30, size: 20 }])
  expect(toSvg(traced)).toContain(
    '<path d="M0 0 10 0 10 -10Z" transform="translate(10 30) rotate(-90)" fill="#20407a"/>',
  )
  // a narrow picture's width is rounded far more than its height
  const low = { ...result, width: 151, height: 1024 }
  const at = { texts: [{ ...text, y: 1900 }], size: { width: 301, height: 2048 } }
  expect(withTexts(low, at, DEFAULTS).texts![0]!.y).toBe(950)
})

it('kept text takes only the colours the trace may use', () => {
  const color = (settings: Parameters<typeof withTexts>[2], from = text.color) =>
    withTexts(result, { texts: [{ ...text, color: from }] }, settings).texts![0]!.color
  const bw = { mode: 'bw', palette: null } as const
  expect(color(bw)).toBe('#000000')
  expect(color(bw, '#f0f0e0')).toBe('#ffffff')
  const colors: [number, number, number][] = [
    [0, 0, 0],
    [255, 255, 255],
  ]
  // as the tracer gives it to a shape of that grey
  expect(color({ mode: 'color', palette: { colors, strict: true } }, '#6e6e6e')).toBe('#ffffff')
  expect(color({ mode: 'color', palette: { colors, strict: false } })).toBe(text.color)
})

it('text that cannot be read leaves the trace to go on, and a stop ends it', async () => {
  const failing = () => Promise.reject(new Error('offline'))
  const kept = await keptText(failing)
  expect(kept).toEqual({ texts: [], unread: 'offline' })
  expect(withTexts(result, kept, DEFAULTS)).toEqual({ ...result, ...kept })
  expect(await keptText(async () => null)).toEqual({ texts: [] })
  await expect(keptText(failing, AbortSignal.abort(new Error('stopped')))).rejects.toThrow(
    'stopped',
  )
})
