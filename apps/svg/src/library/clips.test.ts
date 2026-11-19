// SPDX-License-Identifier: Apache-2.0
// docs/spec/svg-asset-library.md, 15 Hosts (a pixel asset's clips in the SVG Vector editor).
import { describe, expect, it } from 'vitest'
import { sampleProject } from '../engine/sample'
import { exportAnimatedSvg } from '../io/animated-svg-export'
import { exportLottie } from '../io/lottie-export'
import { readSvgFile, serializeSvgFile } from '../io/svg-file'
import type { GroupNode, Project } from '../model/types'
import { applyMotion, motionsFor } from './motion'
import { COIN } from './testing'

const FRAMES = ['spin-1', 'spin-2', 'spin-3', 'spin-4']
const open = () => readSvgFile(COIN, 'objects-pf-coin-pixel.svg').project
const applied = (project: Project, clip: string, at = 0) => {
  let count = 0
  return applyMotion(project, clip, at, () => `k${(count += 1)}`)
}
/** each frame group's opacity at `time`, by frame */
const shown = (project: Project, time: number) => {
  const sampled = sampleProject(project, time)
  return project.rootIds.map((id) => sampled.get(id)?.opacity ?? project.nodes[id].opacity)
}

describe('pixel clips', () => {
  it('a frames asset opens with a group per frame, the first shown, and keeps its clips', () => {
    const project = open()
    const groups = project.rootIds.map((id) => project.nodes[id] as GroupNode)
    expect(groups.map((g) => [g.type, g.name, g.boneId, g.opacity])).toEqual(
      FRAMES.map((f, i) => ['group', f, 'sprite', i ? 0 : 1]),
    )
    expect(project.asset).toMatchObject({
      rig: 'frames',
      frames: { fps: 8, clips: { spin: FRAMES } },
    })
    expect(motionsFor(project)).toEqual([{ id: 'spin', label: 'spin' }])
    // the clips survive save and reopen
    expect(readSvgFile(serializeSvgFile(project), 'coin.svg').project.asset).toEqual(project.asset)
  })

  it('a clip writes hold opacity keys for the frame groups to the end of the document', () => {
    const before = open()
    const project = applied(before, 'spin', 100)
    // four slots of 125 ms from the playhead, repeated to the end (at least once)
    expect(project.duration).toBe(Math.max(before.duration, 600))
    expect(applied({ ...before, duration: 200 }, 'spin', 100).duration).toBe(600)
    for (const track of project.tracks) {
      expect(track.property).toBe('opacity')
      expect(track.keyframes.every((k) => k.easing.kind === 'hold')).toBe(true)
    }
    for (const [time, at] of [
      [100, 0],
      [230, 1],
      [360, 2],
      [490, 3],
      [610, 0],
    ] as const)
      expect(shown(project, time), `${time} ms`).toEqual(FRAMES.map((_, i) => (i === at ? 1 : 0)))
  })

  it("a clip's hold keys play in the animated SVG, Lottie and video exports", () => {
    const project = applied(open(), 'spin')
    // animated SVG: CSS keyframes that jump (steps), never fade between frames
    const svg = exportAnimatedSvg(project, { loop: true })
    expect(svg).toMatch(/steps\(1, ?end\)/)
    // Lottie: the frame layers' opacity keys hold (h: 1)
    const layers = (
      exportLottie(project).lottie as {
        layers: { nm: string; ks: { o: { a: number; k: { h?: number }[] } } }[]
      }
    ).layers.filter((layer) => FRAMES.includes(layer.nm))
    expect(layers).toHaveLength(4)
    for (const { ks } of layers) {
      expect(ks.o.a).toBe(1)
      expect(ks.o.k.slice(0, -1).every((key) => key.h === 1)).toBe(true)
    }
    // video: each frame is sampled as the engine draws it, one frame group at a time
    for (const time of [0, 62, 125, 300, 499])
      expect(shown(project, time).filter((v) => v === 1)).toHaveLength(1)
  })
})
