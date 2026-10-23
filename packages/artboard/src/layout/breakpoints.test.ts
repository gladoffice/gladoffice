// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { CanvasElement } from '../types'
import { softBreaks, softText } from './breakpoints'

const text = (t: string, more: object = {}): CanvasElement =>
  ({ id: 't', type: 'text', text: t, role: 'body', fontSize: 18, x: 0, y: 0, width: 400, height: 80, rotation: 0, opacity: 1, ...more }) as never

describe('soft line breaks (docs/spec/auto-layout.md)', () => {
  it('running text loses breaks inside sentences below desktop', () => {
    const el = text('Genossenschaftlicher Verleih, faire\nTagessätze für alle Mitglieder.\nNeuer Absatz hier.')
    expect(softBreaks(el)).toEqual([35])
    expect(softText(el)).toBe('Genossenschaftlicher Verleih, faire Tagessätze für alle Mitglieder.\nNeuer Absatz hier.')
  })

  it('short lines, list items and headings keep their breaks', () => {
    expect(softBreaks(text('Marktgraben 14\n6020 Innsbruck'))).toEqual([])
    expect(softBreaks(text('Bring a notebook and a pencil\n- one sheet of paper'))).toEqual([])
    expect(softBreaks(text('A long heading that runs past twenty\ncharacters', { role: 'heading', fontSize: 40 }))).toEqual([])
  })
})
