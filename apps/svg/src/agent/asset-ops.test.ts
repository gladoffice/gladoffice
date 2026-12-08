// SPDX-License-Identifier: Apache-2.0
// svg_apply's applyMotion, setSwatch and transform's anchor (docs/spec/svg-editor.md, AI, Assets).
import { describe, expect, it } from 'vitest'
import { readSvgFile } from '../io/svg-file'
import { COIN, PERSON } from '../library/testing'
import { getNodeWorldBBox } from '../model/geometry'
import { createBlankProject } from '../model/factories'
import type { Project } from '../model/types'
import { describeSvgObject } from './describe'
import { applySvgOpsWith, type SvgOpsResult } from './svg-ops'

const open = (text: string) => readSvgFile(text, 'asset.svg').project

function ok(result: SvgOpsResult): Project {
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result.project
}
const run = (project: Project, ops: unknown[]) => ok(applySvgOpsWith(project, ops))
const error = (project: Project, ops: unknown[]) => {
  const result = applySvgOpsWith(project, ops)
  if (!('failure' in result)) throw new Error('the batch was applied')
  return result.failure.error
}

describe('svg_apply on an opened asset', () => {
  it("applyMotion writes a motion svg_read lists as the Motion menu does, and names the drawing's motions when refused", () => {
    const person = open(PERSON)
    const motions = describeSvgObject(person).motions as string[]
    expect(motions).toContain('walk')
    const walked = run(person, [{ op: 'applyMotion', motion: 'walk', at: 0 }])
    const boneTracks = walked.tracks.filter((track) => track.boneId !== undefined)
    expect(boneTracks.length).toBeGreaterThan(0)
    expect(walked.duration).toBeGreaterThanOrEqual(person.duration)

    expect(error(person, [{ op: 'applyMotion', motion: 'fly' }])).toContain(
      `its motions: ${motions.join(', ')}`,
    )
    expect(error(createBlankProject(), [{ op: 'applyMotion', motion: 'walk' }])).toContain(
      'no motions',
    )
  })

  it("applyMotion writes a pixel asset's clip", () => {
    const coin = open(COIN)
    const [clip] = describeSvgObject(coin).motions as string[]
    const spun = run(coin, [{ op: 'applyMotion', motion: clip }])
    expect(spun.tracks.some((track) => track.property === 'opacity')).toBe(true)
  })

  it('setSwatch recolours a swatch and every use of it, a tone alone by id.tone', () => {
    const person = open(PERSON)
    const swatches = describeSvgObject(person).swatches as { id: string }[]
    expect(swatches.map((swatch) => swatch.id)).toContain('skin')
    const next = run(person, [{ op: 'setSwatch', swatch: 'skin', color: '#7fa0e9' }])
    expect(next.swatches!.find((swatch) => swatch.id === 'skin')!.color).toBe('#7fa0e9')
    const face = Object.values(next.nodes).find(
      (node) => node.attrs?.['data-gladoffice-swatch'] === 'skin',
    )!
    expect(face.fill).toEqual({ kind: 'solid', color: '#7fa0e9' })

    const shaded = run(person, [{ op: 'setSwatch', swatch: 'skin.shade', color: '#223344' }])
    const skin = shaded.swatches!.find((swatch) => swatch.id === 'skin')!
    expect(skin.tones!.shade).toBe('#223344')
    expect(skin.color).toBe(person.swatches!.find((swatch) => swatch.id === 'skin')!.color)

    expect(error(person, [{ op: 'setSwatch', swatch: 'skn', color: '#000000' }])).toContain(
      'the swatches: ',
    )
    expect(
      error(createBlankProject(), [{ op: 'setSwatch', swatch: 'skin', color: '#000000' }]),
    ).toContain('no swatches')
  })

  it('transform ax, ay move the anchor and keep the layer in place; rotation then turns about it', () => {
    const base = run(createBlankProject(), [
      { op: 'addRect', id: 'arm', x: 100, y: 100, width: 80, height: 20, rotation: 30 },
    ])
    const box = getNodeWorldBBox(base, 'arm')
    const moved = run(base, [{ op: 'transform', ids: ['arm'], ax: 0, ay: 10 }])
    expect(moved.nodes.arm!.transform).toMatchObject({ anchorX: 0, anchorY: 10 })
    const after = getNodeWorldBBox(moved, 'arm')!
    for (const key of ['x', 'y', 'width', 'height'] as const)
      expect(after[key]).toBeCloseTo(box![key], 6)
    expect(describeSvgObject(moved).layers).toEqual([expect.objectContaining({ ax: 0, ay: 10 })])

    // the pivot stays put while the arm turns about it
    const pivot = (project: Project) => {
      const t = project.nodes.arm!.transform
      return { x: t.x + t.anchorX, y: t.y + t.anchorY }
    }
    const turned = run(moved, [{ op: 'transform', ids: ['arm'], rotation: 90 }])
    expect(pivot(turned).x).toBeCloseTo(pivot(moved).x, 6)
    expect(pivot(turned).y).toBeCloseTo(pivot(moved).y, 6)
  })

  it('transform ax, ay on a layer with position keys is rejected', () => {
    const keyed = run(createBlankProject(), [
      { op: 'addRect', id: 'arm', x: 100, y: 100, width: 80, height: 20, rotation: 90 },
      {
        op: 'setKeys',
        node: 'arm',
        property: 'y',
        keys: [
          { time: 0, value: 100 },
          { time: 500, value: 200 },
        ],
      },
    ])
    expect(error(keyed, [{ op: 'transform', ids: ['arm'], ax: 0 }])).toContain('has y keys')
  })
})
