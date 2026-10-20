// SPDX-License-Identifier: Apache-2.0
// The style brief block of the AI's system prompt (docs/spec/agent-editors.md, Visual
// styles and the AI).
import { describe, expect, it, vi } from 'vitest'
import { BRIEF_CHARS, loadStyleBrief, styleBriefPrompt } from './style-brief'

const style = { id: 'woodcut' }

describe('the style brief', () => {
  it('the style brief block names the style and caps the brief', () => {
    const lines = styleBriefPrompt(style, 'Short, plain copy. Avoid gradients.').split('\n')
    expect(lines[0]).toContain('"woodcut"')
    expect(lines[0]).toMatch(/never imitate them with design_apply/)
    expect(lines[1]).toBe('Short, plain copy. Avoid gradients.')
    expect(lines).toHaveLength(2)
    const long = styleBriefPrompt(style, 'word '.repeat(1000)).split('\n')[1]!
    expect(long.length).toBeLessThanOrEqual(BRIEF_CHARS)
    expect(long.endsWith('…')).toBe(true)
    // no brief, no block
    expect(styleBriefPrompt(style, '  ')).toBe('')
  })

  it('a brief that fails to load leaves the system prompt as it was', async () => {
    const brief = vi.fn(async () => 'Calm copy.')
    expect(await loadStyleBrief({ brief }, style, 'de')).toContain('Calm copy.')
    // the user's language goes to stylepick, which picks the brief's
    expect(brief).toHaveBeenCalledWith(style, 'de')
    expect(await loadStyleBrief({ brief }, undefined, 'en')).toBe('')
    expect(await loadStyleBrief({}, style, 'en')).toBe('')
    expect(await loadStyleBrief(null, style, 'en')).toBe('')
    const failing = { brief: async () => Promise.reject(new Error('offline')) }
    expect(await loadStyleBrief(failing, style, 'en')).toBe('')
  })
})
