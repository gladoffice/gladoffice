// SPDX-License-Identifier: Apache-2.0
// Slide show tools (docs/spec/editors.md, Slide show tools).
import { describe, expect, it } from 'vitest'
import { locale } from '../../i18n'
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
  it('Ctrl+P, Ctrl+I, Ctrl+L, Ctrl+A and Esc switch the tool', () => {
    const tools = new ShowTools()
    expect(tools.key(key('p', { ctrlKey: true }), 's1')).toBe(true)
    expect(tools.tool).toBe('pen')
    expect(tools.key(key('l', { metaKey: true }), 's1')).toBe(true)
    expect(tools.tool).toBe('laser')
    expect(tools.key(key('a', { ctrlKey: true }), 's1')).toBe(true)
    expect(tools.tool).toBe('arrow')
    expect(tools.key(key('i', { ctrlKey: true }), 's1')).toBe(true)
    expect(tools.tool).toBe('highlighter')
    expect(tools.key(key('Escape'), 's1')).toBe(true)
    expect(tools.tool).toBe('arrow')
    // with the arrow, Esc is the show's own (it ends the show)
    expect(tools.key(key('Escape'), 's1')).toBe(false)
  })

  it('the phone’s laser gives the tool in hand back when it is lifted', () => {
    const tools = new ShowTools()
    tools.use('pen')
    tools.point({ page: 's1', x: 1, y: 2 })
    tools.point({ page: 's1', x: 3, y: 4 })
    expect([tools.tool, tools.laser]).toEqual(['laser', { page: 's1', x: 3, y: 4 }])
    tools.point(null)
    expect([tools.tool, tools.laser]).toEqual(['pen', null])
    // a tool taken up on the computer meanwhile stays, and so does its own laser
    tools.point({ page: 's1', x: 1, y: 2 })
    tools.use('highlighter')
    tools.point(null)
    expect(tools.tool).toBe('highlighter')
    // the computer's own laser is not the phone's to put down
    tools.use('laser')
    tools.laser = { page: 's1', x: 5, y: 6 }
    tools.point(null)
    expect([tools.tool, tools.laser]).toEqual(['laser', { page: 's1', x: 5, y: 6 }])
    tools.use('laser')
    // the mouse leaves the slide while the phone points
    tools.point({ page: 's1', x: 1, y: 2 })
    tools.laser = null
    tools.point(null)
    expect(tools.tool).toBe('arrow')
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
    tools.addStroke('s1', { d: 'M0 0 L1 1' })
    tools.addStroke('s2', { d: 'M0 0 L2 2' })
    tools.key(key('e'), 's1')
    expect(tools.ink).toEqual({ s2: [{ d: 'M0 0 L2 2' }] })
  })
})

describe('show navigation', () => {
  it('the show and presenter view move with the same keys', () => {
    for (const k of ['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter'])
      expect(showMove(key(k))).toBe('next')
    for (const k of ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'])
      expect(showMove(key(k))).toBe('previous')
    expect([showMove(key('Home')), showMove(key('End')), showMove(key('Escape'))]).toEqual([
      'first',
      'last',
      'end',
    ])
    expect(showMove(key('x'))).toBeNull()
  })

  it('in a right-to-left interface Left is next, as its arrow points', () => {
    locale.current = 'ar'
    try {
      expect(
        ['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp'].map((k) => showMove(key(k))),
      ).toEqual(['next', 'previous', 'next', 'previous'])
    } finally {
      locale.current = 'en'
    }
  })

  it('N, P, S, + and H are show keys only without a modifier', () => {
    expect(['n', 'N', 'p', 'P', 's', '+', 'h'].map((k) => showMove(key(k)))).toEqual([
      'next',
      'next',
      'previous',
      'previous',
      'pause',
      'pause',
      'hidden',
    ])
    for (const k of ['n', 'p', 's', '+', 'h'])
      for (const mod of ['ctrlKey', 'metaKey', 'altKey'])
        expect(showMove(key(k, { [mod]: true }))).toBeNull()
    // the arrows move with a modifier too, as before
    expect(showMove(key('ArrowRight', { ctrlKey: true }))).toBe('next')
  })

  it('the show’s letters follow the keyboard layout', () => {
    // a Russian layout has no Latin letters: the letter of the key's place
    expect(showMove(key('т', { code: 'KeyN' }))).toBe('next')
    expect(showMove(key('з', { code: 'KeyP' }))).toBe('previous')
    expect(showMove(key('ы', { code: 'KeyS' }))).toBe('pause')
    expect(showMove(key('р', { code: 'KeyH' }))).toBe('hidden')
    // Dvorak types its own letters, whatever their place
    expect(showMove(key('n', { code: 'KeyL' }))).toBe('next')
    expect(showMove(key('b', { code: 'KeyN' }))).toBeNull()
  })
})
