// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createPage, createText } from '../utils/factory'
import { styleRange } from '../text/runs'
import { usage } from './embed'

describe('font embedding', () => {
  it('fonts of every run are embedded', () => {
    const page = createPage()
    const el = createText({ text: 'Hello world', fontFamily: 'Inter', fontWeight: 400 })
    styleRange(el, 6, 11, { fontFamily: 'Lora', fontWeight: 700 })
    page.elements.push(el, createText({ text: 'plain', fontFamily: 'Anton', fontWeight: 400 }))
    const used = usage([page])
    expect([...used.keys()].sort()).toEqual(['Anton', 'Inter', 'Lora'])
    expect([...used.get('Lora')!.weights]).toEqual([700])
    expect(String.fromCodePoint(...used.get('Lora')!.chars)).toBe('world')
    expect([...used.get('Inter')!.weights]).toEqual([400])
    expect(String.fromCodePoint(...used.get('Inter')!.chars)).toBe('Helo ')
  })
})
