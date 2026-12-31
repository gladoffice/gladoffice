// SPDX-License-Identifier: Apache-2.0
// Letters whose look changes for good in the video export (docs/spec/pptx-mapping.md, Text
// styles): the text is a picture of the player's page while they change and as they stay.
import { describe, expect, it } from 'vitest'
import type { Step } from '../../animation/timeline'
import { createPage, createText } from '../../utils/factory'
import { sampledAt } from './scene'
import { splitLayers } from './split'

const underline: Step = {
  id: 'label',
  effect: 'pulse',
  kind: 'emphasis',
  duration: 500,
  delay: 1000,
  hold: true,
  fwd: true,
  seg: {
    by: 'grapheme',
    i: true,
    n: 5,
    st: 20,
    d: 420,
    kf: [
      { o: 0, ul: 0 },
      { o: 1, ul: 1 },
    ],
  },
}

const moves = (over: Partial<Step>): Step => ({
  id: 'label',
  effect: 'pulse',
  kind: 'emphasis',
  duration: 400,
  delay: 0,
  kf: [
    { o: 0, scale: 1 },
    { o: 1, scale: 2 },
  ],
  ease: 'linear',
  ...over,
})

/** the moment of the page the text's picture shows at `t`; undefined: its picture at rest */
function shows(auto: Step[]) {
  const page = { ...createPage(), elements: [createText({ id: 'label', text: 'Hello' })] }
  const { layers } = splitLayers(page, 1920, 1080, { auto, clicks: [] }, [], true).meta
  const layer = layers.find((l) => l.chain.at(-1) === 'label')!
  return (t: number) => sampledAt(layer.sampled, t)
}

describe('letters whose look changes in the video export', () => {
  it('one picture shows how they stay, and a later effect of the text plays on it', () => {
    const at = shows([underline, moves({ delay: 2000 }), moves({ delay: 1000, kind: 'exit' })])
    expect(at(1200)).toBe(1200)
    // still from its end until the next effect of the text starts
    expect([at(1500), at(2900)]).toEqual([1500, 1500])
    expect(at(3100)).toBe(3100)
    expect([at(3400), at(3900)]).toEqual([3400, 3400])
    expect(at(4100)).toBe(4100)
  })

  it('letters that go back to their own look leave the text at rest', () => {
    const at = shows([{ ...underline, hold: undefined }])
    expect(at(1200)).toBe(1200)
    expect(at(1600)).toBeUndefined()
  })
})
