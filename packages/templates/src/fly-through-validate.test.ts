// SPDX-License-Identifier: MIT
// Where a template's fly-through may be (docs/spec/fly-through.md, 4.1 and 2.7).
import { describe, expect, it } from 'vitest'
import { flyThroughProblems } from '../scripts/validate-core.mjs'

const flyThrough = { kind: 'road', theme: 'neon' }
const template = (category: string, top: boolean) => ({
  category,
  pages: [{ id: 'a', ...(top ? {} : { flyThrough }) }],
  ...(top ? { flyThrough } : {}),
})

describe('fly-through placement', () => {
  it('a deck or a video template carries a fly-through at its top level, a website on its pages', () => {
    expect(flyThroughProblems(template('presentation', true))).toEqual([])
    for (const category of ['video', 'mobile-video', 'social-story'])
      expect(flyThroughProblems(template(category, true))).toEqual([])
    expect(flyThroughProblems(template('website', false))).toEqual([])
    expect(flyThroughProblems(template('poster', true))).toEqual([
      'fly-through: only presentation and video templates carry a fly-through at the top level',
    ])
    expect(flyThroughProblems(template('video', false))).toEqual([
      'page a: fly-through: only website pages carry a fly-through',
    ])
  })
})
