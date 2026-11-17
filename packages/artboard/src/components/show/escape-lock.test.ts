// SPDX-License-Identifier: Apache-2.0
// Escape in the show's full screen (docs/spec/editors/presentation.md, Interactive slides ›
// Escape in full screen).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EscapeLock, fullScreenLeft, showEscapeDown, showEscapeUp } from './escape-lock'

/** the browser's Keyboard Lock (absent with no argument) */
const stubKeyboard = (kb?: object) => {
  if (kb) Object.defineProperty(navigator, 'keyboard', { configurable: true, value: kb })
  else delete (navigator as { keyboard?: unknown }).keyboard
}

afterEach(() => {
  stubKeyboard()
})

describe('the show Escape lock', () => {
  it('Escape in full screen: decisions with and without Keyboard Lock', () => {
    // supported and granted
    expect(showEscapeDown(true, false)).toBe('wait')
    expect(showEscapeDown(true, true)).toBe('none')
    expect(showEscapeUp(true, true)).toBe(true)
    expect(showEscapeUp(true, false)).toBe(false)
    expect(showEscapeUp(false, true)).toBe(false)
    expect(fullScreenLeft(true, true)).toBe('keep')
    expect(fullScreenLeft(true, false)).toBe('keep')
    // unsupported or refused
    expect(showEscapeDown(false, false)).toBe('end')
    expect(showEscapeDown(false, true)).toBe('end')
    expect(fullScreenLeft(false, true)).toBe('leave-input')
    expect(fullScreenLeft(false, false)).toBe('end')
  })

  it('locks Escape where the browser supports it and releases it', async () => {
    const lock = vi.fn(() => Promise.resolve())
    const unlock = vi.fn()
    stubKeyboard({ lock, unlock })
    const esc = new EscapeLock()
    esc.lock()
    expect(lock).toHaveBeenCalledWith(['Escape'])
    await Promise.resolve()
    expect(esc.held).toBe(true)
    esc.unlock()
    expect(esc.held).toBe(false)
    expect(unlock).toHaveBeenCalledTimes(1)
  })

  it('does nothing where Keyboard Lock is missing', () => {
    stubKeyboard()
    const esc = new EscapeLock()
    expect(() => esc.lock()).not.toThrow()
    expect(esc.held).toBe(false)
    expect(() => esc.unlock()).not.toThrow()
  })

  it('a refused or throwing lock never throws and is not held', async () => {
    stubKeyboard({ lock: () => Promise.reject(new Error('no')), unlock: vi.fn() })
    const refused = new EscapeLock()
    refused.lock()
    await Promise.resolve()
    await Promise.resolve()
    expect(refused.held).toBe(false)
    stubKeyboard({
      lock: () => {
        throw new Error('no')
      },
      unlock: () => {
        throw new Error('no')
      },
    })
    const throwing = new EscapeLock()
    expect(() => throwing.lock()).not.toThrow()
    expect(() => throwing.unlock()).not.toThrow()
    expect(throwing.held).toBe(false)
  })

  it('a lock granted after the show released it is released again', async () => {
    let grant: () => void = () => undefined
    const unlock = vi.fn()
    stubKeyboard({ lock: () => new Promise<void>((r) => (grant = r)), unlock })
    const esc = new EscapeLock()
    esc.lock()
    esc.unlock()
    grant()
    await Promise.resolve()
    expect(esc.held).toBe(false)
    expect(unlock).toHaveBeenCalledTimes(2)
  })
})
