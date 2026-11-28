// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { CanvasElement, Page } from '../types'
import { createGroup, createPage, createText } from '../utils/factory'
import { revealAt, revealing, revealPage, staysVisible } from './reveal'
import { jumpTrack, flyThroughTrack } from './track'

const frame = { width: 1920, height: 1080 }
const refs = ['a', 'b', 'c', 'd'].map((id) => ({ id }))
const track = flyThroughTrack(
  { kind: 'canvas', stops: { b: { reveal: true }, d: { reveal: true } } },
  refs,
  frame,
)
const box = (over: Partial<CanvasElement>): CanvasElement =>
  ({
    id: 'x',
    type: 'shape',
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    rotation: 0,
    opacity: 0.8,
    ...over,
  }) as CanvasElement

describe('zoom reveal (docs/spec/fly-through.md, 11.3)', () => {
  it('zoom reveal hides a stop content far from it and shows it whole at the stop; titles stay', () => {
    // a stop without reveal always shows
    expect(revealAt(track, 0.5, 0)).toBe(1)
    expect(revealAt(track, 1, 1)).toBe(1)
    expect(revealAt(track, 1.05, 1)).toBe(1)
    expect(revealAt(track, 0.5, 1)).toBe(0)
    expect(revealAt(track, 0, 1)).toBe(0)
    const mid = revealAt(track, 0.7, 1)
    expect(mid).toBeGreaterThan(0)
    expect(mid).toBeLessThan(1)
    // closer is more
    expect(revealAt(track, 0.8, 1)).toBeGreaterThan(mid)

    expect(staysVisible(box({ role: 'title' }))).toBe(true)
    expect(staysVisible(box({ role: 'heading' }))).toBe(true)
    expect(
      staysVisible(box({ type: 'text', placeholder: 'title' } as Partial<CanvasElement>)),
    ).toBe(true)
    expect(staysVisible(box({ role: 'body' }))).toBe(false)
    expect(staysVisible(box({ role: 'title', reveal: true }))).toBe(false)
    expect(staysVisible(box({ reveal: false }))).toBe(true)

    const page = {
      id: 'b',
      elements: [box({ id: 't', role: 'title' }), box({ id: 'p' })],
    } as unknown as Page
    const half = revealPage(page, 0.5)
    expect(half.elements.map((e) => e.opacity)).toEqual([0.8, 0.4])
    expect(revealPage(page, 1)).toBe(page)
  })

  it("zoom reveal looks into a group: what stays in it stays and the rest fades, a group without one fades whole, a group's own reveal settles it", () => {
    const heading = createText({ role: 'heading', opacity: 0.8 })
    const body = createText({ opacity: 0.6 })
    const wrapper = createGroup({ children: [heading, body], opacity: 0.4 })
    const nested = createGroup({ children: [wrapper], opacity: 0.7 })
    const plain = createGroup({ children: [createText()], opacity: 0.8 })
    const forced = createGroup({ reveal: true, children: [createText({ role: 'title' })] })
    const kept = createGroup({ reveal: false, children: [createText()] })
    const title = createGroup({ role: 'title', children: [createText()] })
    const page = { ...createPage(), elements: [nested, plain, forced, kept, title] }

    const half = revealPage(page, 0.5)
    expect(half.elements[0]).toEqual({
      ...nested,
      children: [{ ...wrapper, children: [heading, { ...body, opacity: 0.3 }] }],
    })
    expect(half.elements[1]).toEqual({ ...plain, opacity: 0.4 })
    expect(half.elements[2]).toEqual({ ...forced, opacity: 0.5 })
    expect(half.elements[3]).toBe(kept)
    expect(half.elements[4]).toBe(title)
    expect(revealing([wrapper])).toEqual([body])
    expect(revealing(page.elements)).toEqual([body, plain, forced])
    expect(revealPage(page, 1)).toBe(page)
  })

  it('zoom reveal measures a direct jump on the jump', () => {
    const jump = jumpTrack(track, 0, 3)
    // halfway through the jump the arriving stop is still half a move away
    expect(revealAt(jump, 1.5, 3)).toBe(0)
    expect(revealAt(jump, 2.85, 3)).toBeGreaterThan(0.5)
    // the stop the driver crosses is far on a jump
    expect(revealAt(jump, 1, 1)).toBe(0)
    // without the jump view it would be at its stop
    expect(revealAt(track, 1, 1)).toBe(1)
  })
})
