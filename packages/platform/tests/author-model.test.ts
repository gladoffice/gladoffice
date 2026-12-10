// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { modelOf } from '../src/author-model'

describe('author model', () => {
  it('a model is its author without the effort', () => {
    expect(modelOf('Claude Fable 5.2 medium')).toBe('Claude Fable 5.2')
    expect(modelOf('GPT 6.1 Sol xhigh')).toBe('GPT 6.1 Sol')
    expect(modelOf('Antigravity Neon xhigh')).toBe('Antigravity Neon')
    expect(modelOf('Some Model none')).toBe('Some Model')
    expect(modelOf('Claude Fable 5.2 high + Claude Opus 5.5 high')).toBe(
      'Claude Fable 5.2 + Claude Opus 5.5',
    )
    expect(modelOf('Dot')).toBe('Dot')
    expect(modelOf('Claude Debussy')).toBe('Claude Debussy')
  })
})
