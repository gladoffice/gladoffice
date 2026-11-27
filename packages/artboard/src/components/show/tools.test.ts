// SPDX-License-Identifier: Apache-2.0
// Slide show tools (docs/spec/editors.md, Slide show tools).
import { describe, expect, it } from 'vitest'
import { ShowTools, showMove } from './tools.svelte'

const key = (key: string, mods: Partial<KeyboardEvent> = {}) =>
  ({
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...mods,
  }) as KeyboardEvent

describe('slide show keys pick the pen, the laser and a blank screen', () => {
  it('Ctrl+P, Ctrl+L, Ctrl+A and Esc switch the tool', () => {
    const tools = new ShowTools()
    expect(tools.key(key('p', { ctrlKey: true }), 's1')).toBe(true)
    expect(tools.tool).toBe('pen')
    expect(tools.key(key('l', { metaKey: true }), 's1')).toBe(true)
    expect(tools.tool).toBe('laser')
    expect(tools.key(key('a', { ctrlKey: true }), 's1')).toBe(true)
    expect(tools.tool).toBe('arrow')
    tools.use('pen')
    expect(tools.key(key('Escape'), 's1')).toBe(true)
    expect(tools.tool).toBe('arrow')
    // with the arrow, Esc is the show's own (it ends the show)
    expect(tools.key(key('Escape'), 's1')).toBe(false)
  })

  it('B and W blank the screen; any other key brings the slide back', () => {
    const tools = new ShowTools()
    tools.key(key('b'), 's1')
    expect(tools.screen).toBe('black')
    tools.key(key('w'), 's1')
    expect(tools.screen).toBe('white')
    // the key that brings the slide back does nothing else
    expect(tools.key(key('ArrowRight'), 's1')).toBe(true)
    expect(tools.screen).toBe('none')
    expect(tools.key(key('ArrowRight'), 's1')).toBe(false)
  })

  it('E erases the ink of the slide shown', () => {
    const tools = new ShowTools()
    tools.addStroke('s1', 'M0 0 L1 1')
    tools.addStroke('s2', 'M0 0 L2 2')
    tools.key(key('e'), 's1')
    expect(tools.ink).toEqual({ s2: ['M0 0 L2 2'] })
  })
})

describe('show navigation', () => {
  it('the show and presenter view move with the same keys', () => {
    for (const k of ['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter'])
      expect(showMove(k)).toBe('next')
    for (const k of ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'])
      expect(showMove(k)).toBe('previous')
    expect([showMove('Home'), showMove('End'), showMove('Escape')]).toEqual([
      'first',
      'last',
      'end',
    ])
    expect(showMove('x')).toBeNull()
  })

  it('N, P, S, + and H are show keys only without a modifier', () => {
    expect(['n', 'N', 'p', 'P', 's', '+', 'h'].map((k) => showMove(k))).toEqual([
      'next',
      'next',
      'previous',
      'previous',
      'pause',
      'pause',
      'hidden',
    ])
    for (const k of ['n', 'p', 's', '+', 'h']) expect(showMove(k, false)).toBeNull()
    // the arrows move with a modifier too, as before
    expect(showMove('ArrowRight', false)).toBe('next')
  })
})
