// SPDX-License-Identifier: Apache-2.0
// Trace image › Keep text as text (docs/spec/svg-editor.md): the lines over a trace.
import { expect, it } from 'vitest'
import { DEFAULTS, toSvg, withTexts, type TracedText, type TraceResult } from '../src'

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
  const traced = withTexts(result, [text], 200, DEFAULTS)
  expect(traced.texts).toEqual([{ ...text, x: 10, y: 30, size: 20 }])
  expect(toSvg(traced)).toContain(
    '<path d="M0 0 10 0 10 -10Z" transform="translate(10 30) rotate(-90)" fill="#20407a"/>',
  )
})

it('kept text takes only the colours the trace may use', () => {
  const color = (settings: Parameters<typeof withTexts>[3], from = text.color) =>
    withTexts(result, [{ ...text, color: from }], 100, settings).texts![0]!.color
  const bw = { mode: 'bw', palette: null } as const
  expect(color(bw)).toBe('#000000')
  expect(color(bw, '#f0f0e0')).toBe('#ffffff')
  const colors: [number, number, number][] = [
    [255, 0, 0],
    [0, 0, 255],
  ]
  expect(color({ mode: 'color', palette: { colors, strict: true } })).toBe('#0000ff')
  expect(color({ mode: 'color', palette: { colors, strict: false } })).toBe(text.color)
})
