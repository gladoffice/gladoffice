// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { escapeMarkup } from '../src/escape'

describe('escapeMarkup', () => {
  it('escapeMarkup escapes the five markup characters', () => {
    expect(escapeMarkup(`a & b < c > d " e ' f`)).toBe('a &amp; b &lt; c &gt; d &quot; e &#39; f')
    expect(escapeMarkup('&amp;')).toBe('&amp;amp;')
    expect(escapeMarkup('plain text, 中文')).toBe('plain text, 中文')
  })

  it('escapeMarkup keeps an attribute value inside its quotes', () => {
    const value = `x" onload="alert(1)' y`
    const escaped = escapeMarkup(value)
    // neither quote survives, so the value cannot end a "…" or '…' attribute early
    expect(escaped).not.toMatch(/["']/)
    expect(escaped).toBe('x&quot; onload=&quot;alert(1)&#39; y')
  })

  it('escapeMarkup leaves out the control characters XML cannot hold', () => {
    expect(escapeMarkup('page one\fpage\vtwo\u0007\uffff\tend\n')).toBe('page one page two\tend\n')
  })

  it('escapeMarkup takes numbers', () => {
    expect(escapeMarkup(42)).toBe('42')
  })
})
