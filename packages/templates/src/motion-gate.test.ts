// SPDX-License-Identifier: MIT
// The template validator's motion gate (docs/spec/motion/checker.md, Wiring).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { motionGate, motionHash, readBaseline, rebaseline } from '../scripts/motion-gate.mjs'

const shape = (id: string, at: number) => ({
  id,
  type: 'shape',
  shapeId: 'rect',
  x: 100,
  y: 400,
  width: 200,
  height: 200,
  rotation: 0,
  opacity: 1,
  fill: '#336699',
  strokeWidth: 0,
  animation: { effect: 'fade', duration: 400, delay: 0, trigger: 'auto', order: 0, at },
})

/** a two-scene video: the second fades in (a crossfade) and holds 2.6 s */
const template = (over: Record<string, unknown> = {}) => ({
  id: 'video-gate-test',
  category: 'video',
  width: 1920,
  height: 1080,
  pages: [
    { id: 'p1', background: '#ffffff', advanceAfter: 1000, elements: [shape('a', 0)] },
    {
      id: 'p2',
      background: '#ffffff',
      advanceAfter: 3000,
      transition: { effect: 'fade', duration: 400 },
      elements: [shape('b', 0)],
    },
  ],
  ...over,
})

const empty = { version: 1 as const, templates: {} }

describe('motion gate', () => {
  it('a new video template with a fail is blocked', () => {
    const { errors, checked } = motionGate([template()], empty)
    expect(checked).toBe(1)
    expect(errors).toEqual([
      expect.stringContaining('video-gate-test.json: motion crossfade (scene 1, 1.00 s)'),
    ])
    // other categories are not gated
    expect(motionGate([template({ category: 'poster' })], empty).checked).toBe(0)
  })

  it('a baselined template unchanged is not checked', () => {
    const t = template()
    const baseline = {
      version: 1 as const,
      templates: { [t.id]: { hash: motionHash(t), fails: [] } },
    }
    expect(motionGate([t], baseline)).toMatchObject({ errors: [], checked: 0, skipped: 1 })
  })

  it('a changed baselined template may keep its listed fails but not add one', () => {
    const t = template()
    const keeps = {
      version: 1 as const,
      templates: { [t.id]: { hash: 'changed', fails: ['crossfade'] } },
    }
    const kept = motionGate([t], keeps)
    expect(kept.errors).toEqual([])
    expect(kept.notes).toContainEqual(expect.stringContaining('[baseline]'))
    const other = {
      version: 1 as const,
      templates: { [t.id]: { hash: 'changed', fails: ['still'] } },
    }
    expect(motionGate([t], other).errors).toHaveLength(1)
    // a rebaseline never takes a new fail in, but records what passes
    expect(rebaseline([t], empty).templates).toEqual({})
    expect(rebaseline([t], keeps).templates[t.id]).toEqual({
      hash: motionHash(t),
      fails: ['crossfade'],
    })
  })

  it('a real video template is measured as its baseline says', () => {
    const id = 'video-our-family-day-nz-g10709'
    const t = JSON.parse(
      readFileSync(join(import.meta.dirname, '..', 'templates', `${id}.json`), 'utf8'),
    )
    const baseline = readBaseline()
    expect(baseline.templates[id]).toBeDefined()
    expect(rebaseline([t], baseline).templates[id]).toEqual(baseline.templates[id])
  })
})

describe('motion gate: a new check', () => {
  it("recording a new check takes in only unchanged templates' fails", () => {
    const t = template()
    const listed = {
      version: 1 as const,
      templates: { [t.id]: { hash: motionHash(t), fails: [] } },
    }
    // its crossfade stands in for a check added after the template was listed
    expect(rebaseline([t], listed, { record: ['crossfade'] }).templates[t.id]).toEqual({
      hash: motionHash(t),
      fails: ['crossfade'],
    })
    expect(rebaseline([t], listed).templates).toEqual({})
    const changed = { version: 1 as const, templates: { [t.id]: { hash: 'changed', fails: [] } } }
    expect(rebaseline([t], changed, { record: ['crossfade'] }).templates).toEqual({})
    expect(rebaseline([t], empty, { record: ['crossfade'] }).templates).toEqual({})
  })
})
