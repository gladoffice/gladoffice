// SPDX-License-Identifier: MIT
// Where a template's continuous stage may be (docs/spec/slides-stage.md, 4.1 and 2.7).
import { describe, expect, it } from 'vitest'
import { stageProblems } from '../scripts/validate-core.mjs'

const stage = { kind: 'road', theme: 'neon' }
const template = (category: string, top: boolean) => ({
  category,
  pages: [{ id: 'a', ...(top ? {} : { stage }) }],
  ...(top ? { stage } : {}),
})

describe('stage placement', () => {
  it('a deck or a video template carries a stage at its top level, a website on its pages', () => {
    expect(stageProblems(template('presentation', true))).toEqual([])
    for (const category of ['video', 'mobile-video', 'social-story'])
      expect(stageProblems(template(category, true))).toEqual([])
    expect(stageProblems(template('website', false))).toEqual([])
    expect(stageProblems(template('poster', true))).toEqual([
      'stage: only presentation and video templates carry a stage at the top level',
    ])
    expect(stageProblems(template('video', false))).toEqual([
      'page a: stage: only website pages carry a stage',
    ])
  })
})
