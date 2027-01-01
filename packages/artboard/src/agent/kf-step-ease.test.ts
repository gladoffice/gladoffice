// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Stepped eases (on-twos, on-threes) inside a keyframes step's params.kf: refused by the ops,
// dropped with a warning in best effort, still read from files (docs/spec/video.md, 5,
// Stepped eases in a keyframe).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, ElementAnimation } from '../types'
import { createDocument, createPage, createShape } from '../utils/factory'
import { buildTimeline, pageContext } from '../animation/timeline'
import { sampleTimeline } from '../animation/sample'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { applyDesignOps } from './design-ops'
import { keyframesGuide } from './keyframes-guide'

const kf = (ease?: string) =>
  JSON.stringify([
    { offset: 0, x: 0 },
    { offset: 0.5, x: 100 },
    { offset: 0.5, x: 100, ...(ease ? { ease } : {}) },
    { offset: 1, x: 300 },
  ])

const docWith = (animation?: ElementAnimation): ArtboardDocument => {
  const page = { ...createPage(), elements: [createShape({ id: 'a', animation })] }
  return { ...createDocument({ width: 1920, height: 1080 }), kind: 'video', pages: [page] }
}

const add = (params: Record<string, string>, extra: object = {}) => ({
  op: 'addAnimation',
  id: 'a',
  effect: 'keyframes',
  duration: 1000,
  params,
  ...extra,
})

it('keyframes given as a list are refused with the form they take', () => {
  const list = add({}, { params: { kf: [{ offset: 0 }, { offset: 1 }] } })
  const r = applyDesignOps(docWith(), [list])
  expect('failure' in r && r.failure.error).toContain('params.kf: a number, a text or true|false')
  expect('failure' in r && r.failure.error).toContain('a list, as kf, is JSON text')
})

describe('stepped eases inside params.kf', () => {
  it('addAnimation refuses on-twos as a keyframe ease, naming the keyframe and steps(n)', () => {
    const r = applyDesignOps(docWith(), [add({ kf: kf('on-twos') })])
    expect('failure' in r).toBe(true)
    if (!('failure' in r)) return
    expect(r.failure.index).toBe(0)
    expect(r.failure.error).toMatch(/keyframe 2: ease "on-twos"/)
    expect(r.failure.error).toMatch(/12 fps/)
    expect(r.failure.error).toMatch(/steps\(n\)/)
  })

  it('setAnimation refuses on-threes as a keyframe ease', () => {
    const first = applyDesignOps(docWith(), [add({ kf: kf() })])
    if ('failure' in first) throw new Error(first.failure.error)
    const r = applyDesignOps(first.doc, [
      { op: 'setAnimation', id: 'a', index: 0, params: { kf: kf('on-threes') } },
    ])
    expect('failure' in r && r.failure.error).toMatch(/keyframe 2: ease "on-threes".*8 fps/)
  })

  it("a step's own easing on-twos is still accepted", () => {
    const r = applyDesignOps(docWith(), [add({ kf: kf('steps(3)') })])
    expect('failure' in r).toBe(false)
    const own = docWith({
      effect: 'fly-up',
      duration: 600,
      delay: 0,
      trigger: 'auto',
      order: 0,
      easing: 'on-twos',
    })
    const back = parseGladOfficeFile(serializeDoc(own))
    const el = back.pages[0]!.elements[0]!
    expect((el.animation as ElementAnimation).easing).toBe('on-twos')
  })

  it('best effort drops the stepped keyframe ease with a warning', () => {
    const r = applyDesignOps(docWith(), [add({ kf: kf('on-twos') })], { bestEffort: true })
    if ('failure' in r) throw new Error(r.failure.error)
    expect(r.records[0]!.warnings?.[0]).toMatch(/keyframe 2: ease "on-twos" dropped/)
    const a = r.doc.pages[0]!.elements[0]!.animation as ElementAnimation
    const list = JSON.parse(String(a.params!.kf)) as { ease?: string }[]
    expect(list).toHaveLength(4)
    expect(list.some((k) => k.ease)).toBe(false)
  })

  it('a file with on-twos inside kf still opens and plays linear', () => {
    const doc = docWith({
      effect: 'keyframes',
      duration: 1000,
      delay: 0,
      trigger: 'auto',
      order: 0,
      params: { kf: kf('on-twos') },
    })
    const back = parseGladOfficeFile(serializeDoc(doc))
    const page = back.pages[0]!
    const a = page.elements[0]!.animation as ElementAnimation
    expect(String(a.params!.kf)).toContain('on-twos')
    // the segment from offset 0.5 (x 100) to 1 (x 300) is linear: x 200 at 750 ms
    const timeline = buildTimeline(page, pageContext(back, page))
    expect(sampleTimeline(timeline, 750).get('a')!.x).toBeCloseTo(200, 5)
  })

  it('the keyframes guide says stepped eases are refused in a keyframe', () => {
    const guide = keyframesGuide()
    expect(guide).toMatch(/- on-twos: .*12 fps.*refused as a keyframe ease.*steps\(n\)/)
    expect(guide).toMatch(/- on-threes: .*8 fps.*refused as a keyframe ease.*steps\(n\)/)
  })
})
