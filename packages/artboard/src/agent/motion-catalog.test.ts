// SPDX-License-Identifier: Apache-2.0
// The design ops take the Animate panel's catalogue (docs/spec/agent-editors.md, Motion catalogue).
import { describe, expect, it } from 'vitest'
import { CAMERA_ROWS, EFFECT_ROWS, TRANSITION_ROWS } from '../animation/catalogue'
import type { ArtboardDocument, DocKind } from '../types'
import { createDocument, createPage, createShape, createText } from '../utils/factory'
import { applyDesignOps, designGuideTopics } from './design-ops'
import { EFFECT_NAMES, TRANSITION_NAMES } from './motion-catalog'

function doc(kind: DocKind): ArtboardDocument {
  const d: ArtboardDocument = { ...createDocument({ name: 'M', width: 1920, height: 1080 }), kind }
  d.pages[0]!.elements = [
    Object.assign(createShape({ x: 10, y: 10 }), { id: 'box' }),
    Object.assign(createText({ text: 'Hi', x: 10, y: 300 }), { id: 'title' }),
  ]
  d.pages.push({ ...createPage(), id: 'two', elements: [] })
  return d
}
const run = (kind: DocKind, ops: unknown[]) => applyDesignOps(doc(kind), ops)
const error = (r: ReturnType<typeof run>) => ('failure' in r ? r.failure.error : 'applied')

describe('motion catalogue', () => {
  it('the op schemas take every effect and transition of the Animate panel', () => {
    expect(EFFECT_NAMES.length).toBeGreaterThan(150)
    for (const r of EFFECT_ROWS) if (r.id !== 'living-photo') expect(EFFECT_NAMES).toContain(r.id)
    expect(TRANSITION_NAMES).toEqual(['none', ...TRANSITION_ROWS.map((r) => r.id)])
    const text = designGuideTopics()
      .find((t) => t.name === 'effects')!
      .text()
    for (const r of [...EFFECT_ROWS, ...TRANSITION_ROWS, ...CAMERA_ROWS])
      if (r.id !== 'living-photo') expect(text).toContain(`- ${r.id}: `)
  })

  it("the video guide's whip-pan transition and loop trigger are accepted", () => {
    const r = run('video', [
      { op: 'setTransition', page: 0, effect: 'whip-pan', duration: 200 },
      { op: 'addAnimation', id: 'box', effect: 'pulse', trigger: 'loop' },
    ])
    expect(error(r)).toBe('applied')
    if ('doc' in r) {
      expect(r.doc.pages[0]!.transition).toMatchObject({ effect: 'whip-pan', duration: 200 })
      expect(r.doc.pages[0]!.elements[0]!.animation).toMatchObject({
        effect: 'pulse',
        trigger: 'loop',
      })
    }
  })

  it('a step takes the trigger its effect plays with, and a document refuses one it lacks', () => {
    const site = run('site', [
      { op: 'addAnimation', id: 'box', effect: 'hover-lift' },
      { op: 'addAnimation', id: 'title', effect: 'float' },
    ])
    if (!('doc' in site)) throw new Error(error(site))
    const [box, title] = site.doc.pages[0]!.elements
    expect(box!.animation).toMatchObject({ effect: 'hover-lift', trigger: 'hover' })
    expect(title!.animation).toMatchObject({ effect: 'float', trigger: 'loop' })
    expect(
      error(run('site', [{ op: 'addAnimation', id: 'box', effect: 'fade', trigger: 'hover' }])),
    ).toMatch(/fade plays with trigger auto or click/)
    expect(error(run('deck', [{ op: 'addAnimation', id: 'box', effect: 'hover-lift' }]))).toMatch(
      /trigger hover is not offered in a presentation/,
    )
  })

  it('a hover or scroll effect is refused where the panel does not list it; a scroll scrub keeps its path', () => {
    expect(
      error(
        run('app', [{ op: 'addAnimation', id: 'box', effect: 'cursor-trail', trigger: 'hover' }]),
      ),
    ).toMatch(/cursor-trail is not offered in a app/)
    const site = run('site', [
      {
        op: 'addAnimation',
        id: 'box',
        effect: 'scroll-scrub',
        params: { of: 'path' },
        path: 'M0 0 L120 0',
      },
    ])
    if (!('doc' in site)) throw new Error(error(site))
    expect(site.doc.pages[0]!.elements[0]!.animation).toMatchObject({ path: 'M0 0 L120 0' })
  })

  it('setAnimation switching to a loop effect takes its loop trigger', () => {
    const r = run('deck', [
      { op: 'addAnimation', id: 'box', effect: 'fade' },
      { op: 'setAnimation', id: 'box', index: 0, effect: 'float' },
    ])
    if (!('doc' in r)) throw new Error(error(r))
    expect(r.doc.pages[0]!.elements[0]!.animation).toMatchObject({
      effect: 'float',
      trigger: 'loop',
    })
  })

  it('setTransition takes the options and only the transitions a document offers', () => {
    const r = run('deck', [
      { op: 'setTransition', page: 0, effect: 'push', params: { from: 'left' } },
    ])
    if (!('doc' in r)) throw new Error(error(r))
    expect(r.doc.pages[0]!.transition).toMatchObject({ effect: 'push', params: { from: 'left' } })
    expect(error(run('site', [{ op: 'setTransition', page: 0, effect: 'page-curl' }]))).toMatch(
      /not offered in a website/,
    )
  })

  it('setSlideTimeline is for decks', () => {
    expect(error(run('video', [{ op: 'setSlideTimeline', page: 0 }]))).toMatch(/for a deck/)
  })
  it('setCamera sets, keeps and removes a page camera move', () => {
    const r = run('video', [
      { op: 'setCamera', page: 0, move: 'drift', amount: 0.01 },
      { op: 'setCamera', page: 0, move: 'drift', direction: 'left' },
      { op: 'setCamera', page: 1, move: 'push-in' },
      { op: 'setCamera', page: 1, move: null },
    ])
    if (!('doc' in r)) throw new Error(error(r))
    expect(r.doc.pages[0]!.camera).toEqual({ move: 'drift', amount: 0.01, direction: 'left' })
    expect(r.doc.pages[1]!.camera).toBeUndefined()
    expect(error(run('site', [{ op: 'setCamera', page: 0, move: 'drift' }]))).toMatch(/website/)
  })
})
