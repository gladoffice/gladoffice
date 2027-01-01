// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { displayProjectAt } from '../engine/apply'
import { exportStaticSvg } from '../io/svg-export'
import { readSvgFile, serializeSvgFile } from '../io/svg-file'
import { applyMatrix, matrixForTransform } from '../model/geometry'
import type { Project } from '../model/types'
import { withRecording } from './apply'
import { asRecording } from './protocol'
import { recording, sample, scripted } from './testing'

const keysOf = (project: Project) =>
  Object.fromEntries(project.tracks.map((track) => [track.property, track.keyframes.length]))
const RECT = 'M0 0L10 0L10 80L0 80Z'
const circle = (r: number) => `M${r} 0A${r} ${r} 0 0 1 ${-r} 0A${r} ${r} 0 0 1 ${r} 0Z`

describe('a recording as tracks', () => {
  it('a turn about a point is one track of two keys, and the script is gone', () => {
    const project = scripted('<rect id="hand" x="100" y="20" width="10" height="80"/>')
    const turn = (ms: number) => {
      const angle = (ms / 4000) * 2 * Math.PI
      const [a, b] = [Math.cos(angle), Math.sin(angle)]
      // rotate(angle 105 100) before the rectangle's own 100, 20
      return sample(0, 0, RECT, {
        matrix: [a, b, -b, a, 105 - 5 * a + 80 * b, 100 - 5 * b - 80 * a],
      })
    }
    const applied = withRecording(project, recording('hand', turn(0), turn))!
    expect(applied.span).toMatchObject({ kind: 'loop', frames: 120 })
    expect(keysOf(applied.project)).toEqual({ rotation: 2 })
    expect(applied.project.duration).toBe(4000)
    expect(applied.project.loop).toBeUndefined()
    expect(applied.project.preserved!.head.join('')).not.toContain('script')
    // the far end of the hand is where the script had it
    const node = displayProjectAt(applied.project, 1000).nodes.hand!
    const tip = applyMatrix(matrixForTransform(node.transform), { x: 5, y: 0 })
    expect(tip.x).toBeCloseTo(185, 0)
    expect(tip.y).toBeCloseTo(100, 0)
  })

  it('a circle that moves, grows from nothing and fades plays once and keeps its stroke', () => {
    const project = scripted('<circle id="dot" cx="50" cy="60" r="0" fill="#f00" stroke="#00f"/>')
    const at = (t: number) =>
      sample(50 + 100 * t, 60, circle(20 * t), {
        opacity: 1 - t / 2,
        fill: [255 * (1 - t), 0, 255 * t, 1],
        stroke: [0, 0, 255, 1],
      })
    const applied = withRecording(
      project,
      recording('dot', at(0), (ms) => at(Math.min(1, ms / 1000))),
    )!
    expect(applied.span).toEqual({ kind: 'still', frames: 30 })
    expect(applied.project).toMatchObject({ duration: 1000, loop: false })
    expect(keysOf(applied.project)).toEqual({ x: 2, pathD: 2, opacity: 2, fillColor: 2 })
    expect(displayProjectAt(applied.project, 500).nodes.dot).toMatchObject({
      type: 'path',
      d: 'M10 0 A10 10 0 0 1 -10 0 A10 10 0 0 1 10 0 Z',
      opacity: 0.75,
      stroke: { width: 1 },
      transform: { x: 100, y: 60, scaleX: 1, scaleY: 1 },
    })
  })

  it('a line whose ends move becomes a path that does', () => {
    const project = scripted('<line id="rope" x1="10" y1="10" x2="60" y2="10" stroke="#0f0"/>')
    const at = (y: number) => sample(10, 10, `M0 0L50 ${y}`, { stroke: [0, 255, 0, 1] })
    const applied = withRecording(
      project,
      recording('rope', at(0), (ms) => at(Math.min(ms, 2000) / 20)),
    )!
    expect(keysOf(applied.project)).toEqual({ pathD: 2 })
    const rope = displayProjectAt(applied.project, 1000).nodes.rope!
    expect(rope).toMatchObject({ type: 'path', d: 'M0 0 L50 50', transform: { x: 10, y: 10 } })
  })

  it('an outline that gains points is held at each, and one that cannot be read is named', () => {
    const at = (d: string) => sample(0, 0, d)
    const project = scripted('<path id="trail" d="M0 0L1 1"/>')
    const grows = (ms: number) => at(`M0 0${'L5 5'.repeat(1 + Math.min(3, Math.floor(ms / 500)))}`)
    const held = withRecording(project, recording('trail', at('M0 0L1 1'), grows))!
    expect(held.project.tracks.map(({ keyframes }) => keyframes.map(({ time }) => time))).toEqual([
      [0, 500, 1000, 1500],
    ])
    expect(held.project.duration).toBe(1500)
    expect(held.losses).toEqual([])
    const broken = withRecording(
      project,
      recording('trail', at('M0 0L1 1'), (ms) => at(ms < 500 ? 'M0 0L1 1' : '"><x')),
    )!
    expect(broken.losses).toEqual(['other'])
    expect(JSON.stringify(broken.project)).not.toContain('<x')
  })

  it('an element the script adds is a layer in its place, seen only while it is there', () => {
    const project = scripted('<g id="sky"><rect id="moon" width="5" height="5"/></g>')
    const applied = withRecording(
      project,
      recording(
        'added-1',
        null,
        (ms) =>
          sample(Math.min(ms, 2000) / 10, 5, circle(3), {
            opacity: ms >= 1000 && ms < 2000 ? 1 : 0,
          }),
        {
          added: [
            {
              markup:
                '<circle xmlns="http://www.w3.org/2000/svg" data-glad-layer="added-1" cx="100" cy="5" r="3"/>',
              parent: 'sky',
              before: 'moon',
            },
          ],
        },
      ),
    )!
    const sky = applied.project.nodes.sky!
    const id = sky.type === 'group' ? sky.children[0]! : ''
    expect(sky).toMatchObject({ children: [id, 'moon'] })
    const opacity = [500, 1500, 1990].map(
      (ms) => displayProjectAt(applied.project, ms).nodes[id]!.opacity,
    )
    expect(opacity).toEqual([0, 1, 1])
    expect(applied.project.nodes[id]).toMatchObject({ type: 'ellipse', rx: 3, attrs: {} })
    expect(displayProjectAt(applied.project, 1500).nodes[id]!.transform.x).toBeCloseTo(150, 0)
  })

  it('a layer kept as markup moves and fades from where its markup has it', () => {
    const project = scripted(
      '<text id="note" x="5" y="9" opacity="0.5">a<tspan fill="red">b</tspan></text>',
    )
    expect(project.nodes.note!.type).toBe('foreign')
    const at = (t: number) => sample(5 + 40 * t, 9, '', { opacity: 0.5 - t / 2 })
    const applied = withRecording(
      project,
      recording('note', at(0), (ms) => at(Math.min(1, ms / 1000))),
    )!
    const note = displayProjectAt(applied.project, 500).nodes.note!
    expect(note).toMatchObject({ transform: { x: 20, y: 0 }, opacity: 0.25 })
    expect(note.type === 'foreign' && note.markup).not.toContain('opacity')
  })

  it('a layer hidden at the start is seen once the script shows it', () => {
    const project = scripted(
      '<rect id="box" width="10" height="80" visibility="hidden"/>' +
        '<text id="note" style="visibility:hidden;opacity:.5;fill:red">a<tspan fill="red">b</tspan></text>',
    )
    for (const [key, d] of [
      ['box', RECT],
      ['note', ''],
    ] as const) {
      const at = (opacity: number) => sample(0, 0, d, { opacity })
      const { project: shown } = withRecording(
        project,
        recording(key, at(0), (ms) => at(ms < 1000 ? 0 : 1)),
      )!
      const file = exportStaticSvg(displayProjectAt(shown, 1000))
      const [element] = new RegExp(`<(rect|text)[^>]*id="${key}"[^>]*>`).exec(file)!
      expect(element).not.toMatch(/hidden|opacity/)
      if (key === 'note') expect(element).toContain('fill:red')
      expect(displayProjectAt(shown, 500).nodes[key]!.opacity).toBe(0)
    }
  })

  it('an outline that starts empty is not seen until it has something', () => {
    const project = scripted('<path id="trail" d="" stroke="#00f"/>')
    const { project: drawn, losses } = withRecording(
      project,
      recording('trail', sample(0, 0), (ms) => sample(0, 0, ms < 1000 ? '' : 'M0 0L50 0')),
    )!
    expect(losses).toEqual([])
    expect(displayProjectAt(drawn, 500).nodes.trail!.opacity).toBe(0)
    expect(displayProjectAt(drawn, 1000).nodes.trail).toMatchObject({ d: 'M0 0 L50 0', opacity: 1 })
  })

  it('an outline that stays takes no room, and too much motion is refused', () => {
    const long = `M0 0${'L5 5'.repeat(40_000)}`
    const project = scripted('<path id="trail" d="M0 0L1 1"/>')
    const fades = (ms: number) => sample(0, 0, long, { opacity: ms < 1000 ? 1 : 0.5 })
    expect(keysOf(withRecording(project, recording('trail', fades(0), fades))!.project)).toEqual({
      opacity: 3,
    })
    const turns = (ms: number) => sample(0, 0, ms < 1000 ? long : long.replaceAll('5', '6'))
    expect(() => withRecording(project, recording('trail', turns(0), turns))).toThrow('too much')
  })

  it('saves as an animated SVG with no script that opens as it was', () => {
    const project = scripted('<rect id="box" width="10" height="80"/>')
    const at = (ms: number) => sample(50 * Math.sin((ms / 2000) * 2 * Math.PI), 0, RECT)
    const { project: moved } = withRecording(project, recording('box', at(0), at))!
    const file = serializeSvgFile(moved)
    expect(file).toContain('@keyframes')
    expect(file).not.toContain('<script')
    expect(readSvgFile(file, 'a.svg').project.tracks).toEqual(moved.tracks)
  })
})

it('an answer that is not a recording is refused', () => {
  const good = recording('a', sample(0, 0), () => sample(0, 0))
  expect(asRecording(good)).toEqual(good)
  expect(asRecording(null)).toBeNull()
  expect(asRecording({ ...good, added: [{ markup: 4 }] })).toBeNull()
  const [element] = good.elements
  const long = { ...element, samples: Array(1e5).fill(element!.samples[0]) }
  expect(asRecording({ ...good, elements: [long] })).toBeNull()
  expect(asRecording({ ...good, elements: [{ ...element, samples: [] }] })).toBeNull()
  const bad = sample(0, 0, '', { matrix: [1, 0, 0, Number.NaN, 0, 0] })
  expect(asRecording(recording('a', bad, () => bad))).toBeNull()
})
