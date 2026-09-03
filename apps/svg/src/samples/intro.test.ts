import { describe, expect, it } from 'vitest'
import { interpolateValue } from '../engine/interpolate'
import { createIntroSample, INTRO_SAMPLE_PROJECT_ID } from './intro'

describe('intro sample', () => {
  it('provides a valid three-second multi-layer animation showcase', () => {
    const project = createIntroSample()
    const properties = new Set(project.tracks.map((track) => track.property))

    expect(project.id).toBe(INTRO_SAMPLE_PROJECT_ID)
    expect(project.duration).toBe(3000)
    expect(project.rootIds.length).toBeGreaterThan(1)
    expect(Object.keys(project.nodes).length).toBeGreaterThan(6)
    for (const property of ['x', 'scaleX', 'scaleY', 'opacity', 'fillColor', 'dashOffset', 'pathD'] as const) {
      expect(properties.has(property)).toBe(true)
    }

    for (const track of project.tracks) {
      expect(project.nodes[track.nodeId]).toBeDefined()
      expect(track.keyframes.map((keyframe) => keyframe.time)).toEqual(
        [...track.keyframes].map((keyframe) => keyframe.time).sort((left, right) => left - right),
      )
      expect(track.keyframes.every((keyframe) => keyframe.time >= 0 && keyframe.time <= project.duration)).toBe(true)
    }
  })

  it('uses compatible path data for the morph track', () => {
    const project = createIntroSample()
    const morph = project.tracks.find((track) => track.property === 'pathD')
    const from = morph?.keyframes[1]?.value
    const to = morph?.keyframes[2]?.value

    expect(typeof from).toBe('string')
    expect(typeof to).toBe('string')
    const midpoint = interpolateValue('pathD', from!, to!, 0.5)
    expect(midpoint).not.toBe(from)
    expect(midpoint).not.toBe(to)
  })
})
