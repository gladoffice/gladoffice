// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createDefaultProject } from '../model/factories'
import type { AnimTrack, Keyframe } from '../model/types'
import { sampleProject, sampleTrack } from './sample'

function keyframe(
  id: string,
  time: number,
  value: number,
  kind: 'linear' | 'hold' = 'linear',
): Keyframe {
  return { id, time, value, easing: { kind } }
}

function track(keyframes: Keyframe[]): AnimTrack {
  return { id: 'track', nodeId: 'node', property: 'x', keyframes }
}

describe('sampleTrack', () => {
  it('clamps before the first and after the last keyframe', () => {
    const subject = track([keyframe('a', 100, 10), keyframe('b', 200, 30)])
    expect(sampleTrack(subject, 0)).toBe(10)
    expect(sampleTrack(subject, 100)).toBe(10)
    expect(sampleTrack(subject, 200)).toBe(30)
    expect(sampleTrack(subject, 500)).toBe(30)
  })

  it('returns the sole value for a single keyframe', () => {
    expect(sampleTrack(track([keyframe('only', 100, 42)]), -100)).toBe(42)
    expect(sampleTrack(track([keyframe('only', 100, 42)]), 1000)).toBe(42)
  })

  it('uses the left keyframe easing between keyframes', () => {
    const subject = track([
      keyframe('a', 0, 0, 'hold'),
      keyframe('b', 100, 100, 'linear'),
      keyframe('c', 200, 200),
    ])
    expect(sampleTrack(subject, 50)).toBe(0)
    expect(sampleTrack(subject, 100)).toBe(100)
    expect(sampleTrack(subject, 150)).toBe(150)
  })

  it('returns an intermediate keyframe exactly even when path shapes do not interpolate', () => {
    const subject: AnimTrack = {
      id: 'path',
      nodeId: 'node',
      property: 'pathD',
      keyframes: [
        { id: 'a', time: 0, value: 'M0 0 L10 10', easing: { kind: 'linear' } },
        { id: 'b', time: 100, value: 'M0 0 C1 2 3 4 5 6', easing: { kind: 'linear' } },
        { id: 'c', time: 200, value: 'M5 5 C2 3 4 5 6 7', easing: { kind: 'linear' } },
      ],
    }
    expect(sampleTrack(subject, 99)).toBe('M0 0 L10 10')
    expect(sampleTrack(subject, 100)).toBe('M0 0 C1 2 3 4 5 6')
  })

  it('returns an empty value for a defensive empty track', () => {
    expect(sampleTrack(track([]), 10)).toBe('')
  })
})

describe('sampleProject', () => {
  it('collects multiple tracks across multiple nodes', () => {
    const project = createDefaultProject()
    const [first, second] = Object.keys(project.nodes)
    project.tracks = [
      { ...track([keyframe('x0', 0, 0), keyframe('x1', 100, 100)]), id: 'x', nodeId: first },
      {
        ...track([keyframe('o0', 0, 0), keyframe('o1', 100, 1)]),
        id: 'opacity',
        nodeId: first,
        property: 'opacity',
      },
      {
        ...track([keyframe('y0', 0, 10), keyframe('y1', 100, 30)]),
        id: 'y',
        nodeId: second,
        property: 'y',
      },
      { ...track([]), id: 'empty', nodeId: second },
    ]

    const result = sampleProject(project, 50)
    expect(result).toEqual(
      new Map([
        [first, { x: 50, opacity: 0.5 }],
        [second, { y: 20 }],
      ]),
    )
  })
})
