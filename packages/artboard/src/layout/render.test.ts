// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { CanvasElement, Page } from '../types'
import { setOverride } from './breakpoints'
import { resolvedPage } from './render'
import { resolveLayout } from './resolve'

const el = (id: string, more: object): CanvasElement =>
  ({ id, x: 0, y: 0, width: 400, height: 40, rotation: 0, opacity: 1, ...more }) as never

describe('resolvedPage', () => {
  it('draws elements at their resolved boxes with their breakpoint font size', () => {
    const t = setOverride(el('t', { type: 'text', text: 'Hello', fontSize: 64, x: 120, y: 80 }), 'phone', { fontSize: 32 })
    const art = el('art', { type: 'group', width: 600, height: 300, scaleContent: true, layout: { width: 'fill', height: 'ratio' }, children: [] })
    const page = {
      id: 'p',
      background: '#fff',
      height: 900,
      elements: [t, art],
      autoLayout: { direction: 'column', gap: 0, padding: { t: 0, r: 0, b: 0, l: 0 }, align: 'start', justify: 'start' },
    } as Page
    const { boxes } = resolveLayout(page, 300, () => 40, { designWidth: 1440 })
    const shown = resolvedPage(page, boxes, 300)
    const [a, b] = shown.elements as [Extract<CanvasElement, { type: 'text' }>, Extract<CanvasElement, { type: 'group' }>]
    expect([a.x, a.y, a.width, a.fontSize]).toEqual([0, 0, 300, 32])
    expect([b.y, b.width, b.height, b.drawScale]).toEqual([40, 300, 150, 0.5])
  })

  it('scales a run’s own size with the breakpoint’s size, leaving the stored text', () => {
    const paragraphs = [{ runs: [{ text: 'Big', fontSize: 60 }] }]
    const t = setOverride(el('t', { type: 'text', text: 'Big', fontSize: 40, paragraphs }), 'phone', { fontSize: 20 })
    const page = {
      id: 'p',
      background: '#fff',
      height: 900,
      elements: [t],
      autoLayout: { direction: 'column', gap: 0, padding: { t: 0, r: 0, b: 0, l: 0 }, align: 'start', justify: 'start' },
    } as Page
    const { boxes } = resolveLayout(page, 390, () => 40, { designWidth: 1440 })
    const shown = resolvedPage(page, boxes, 390).elements[0] as Extract<CanvasElement, { type: 'text' }>
    expect(shown.fontSize).toBe(20)
    expect(shown.paragraphs?.[0]?.runs[0]?.fontSize).toBe(30)
    expect(paragraphs[0]!.runs[0]!.fontSize).toBe(60)
  })
})
