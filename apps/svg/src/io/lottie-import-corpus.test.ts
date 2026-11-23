// SPDX-License-Identifier: Apache-2.0
/**
 * The Lottie import corpus (docs/spec/svg-editor.md, Lottie import): every file in
 * `__fixtures__/lottie/` imports; the drawing at chosen times, through the editor's own
 * sampler, matches what a player draws; and import → export → import keeps the drawing
 * when the export writes everything (no export warning).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { displayProjectAt } from '../engine/apply'
import { drawnChildren } from '../model/clip'
import { applyMatrix, getNodeWorldBBox, getNodeWorldMatrix } from '../model/geometry'
import type { Project, SceneNode } from '../model/types'
import { exportLottie } from './lottie-export'
import { importLottie } from './lottie-import'

const folder = resolve(dirname(fileURLToPath(import.meta.url)), '__fixtures__/lottie')
const files = readdirSync(folder)
  .filter((name) => name.endsWith('.json'))
  .sort()

function load(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(resolve(folder, name), 'utf8')) as Record<string, unknown>
}

function round(value: number): number {
  return Math.round(value * 100) / 100 || 0
}

/** Each drawn leaf at `timeMs`, bottom first: its box, paint and opacity as shown. */
function drawing(project: Project, timeMs: number) {
  const shown = displayProjectAt(project, timeMs)
  const leaves: Array<Record<string, unknown>> = []
  const visit = (id: string, opacity: number) => {
    const node = shown.nodes[id]
    if (!node || !node.visible) return
    const alpha = opacity * node.opacity
    if (node.type === 'group') {
      drawnChildren(shown, node).forEach((child) => visit(child, alpha))
      return
    }
    const box = getNodeWorldBBox(shown, id)
    leaves.push({
      id,
      box: [box.x, box.y, box.width, box.height].map(round),
      fill: node.fill,
      stroke: node.stroke?.paint ?? null,
      opacity: round(alpha),
    })
  }
  shown.rootIds.forEach((id) => visit(id, 1))
  return leaves
}

function named(project: Project, name: string): SceneNode {
  const node = Object.values(project.nodes).find((entry) => entry.name === name)
  if (!node) throw new Error(`no node named ${name}`)
  return node
}

/** The node's world box at `timeMs`, rounded: [x, y, width, height]. */
function boxAt(project: Project, name: string, timeMs: number): number[] {
  const shown = displayProjectAt(project, timeMs)
  const box = getNodeWorldBBox(shown, named(project, name).id)
  return [box.x, box.y, box.width, box.height].map(round)
}

/** The opacity a node is drawn with at `timeMs` (its own and its groups'). */
function opacityAt(project: Project, name: string, timeMs: number): number {
  const shown = displayProjectAt(project, timeMs)
  const target = named(project, name).id
  const walk = (ids: string[], opacity: number): number | null => {
    for (const id of ids) {
      const node = shown.nodes[id]
      const alpha = opacity * node.opacity
      if (id === target) return alpha
      if (node.type === 'group') {
        const found = walk(node.children, alpha)
        if (found !== null) return found
      }
    }
    return null
  }
  return round(walk(shown.rootIds, 1) ?? Number.NaN)
}

/** What a player draws, per file: checked at chosen times (ms; 30 fps, so frame f is f / 30 s). */
const PLAYER: Record<string, (project: Project) => void> = {
  'layer-times.json': (project) => {
    expect(opacityAt(project, 'Late', 200)).toBe(0)
    // layer frame 15 − 10 = 5 of 0..10: eased half way
    expect(opacityAt(project, 'Late', 500)).toBe(1)
    expect(boxAt(project, 'Late', 500)).toEqual([50, 0, 20, 20])
    expect(opacityAt(project, 'Late', 1400)).toBe(0)
    expect(opacityAt(project, 'Always', 1400)).toBe(1)
  },
  'solid.json': (project) => {
    expect(boxAt(project, 'Red solid', 0)).toEqual([10, 10, 50, 20])
    expect(named(project, 'Red solid').fill).toEqual({ kind: 'solid', color: '#ff0000' })
  },
  'image.json': (project) => {
    expect(boxAt(project, 'Dot', 0)).toEqual([20, 30, 10, 10])
  },
  'precomposition.json': (project) => {
    // inner frames 0..10 are document frames 5 + 2 · (0..10) = 5..25; frame 15 is half way
    expect(boxAt(project, 'Inner', 0)).toEqual([50, 0, 10, 10])
    expect(boxAt(project, 'Inner', 500)).toEqual([100, 0, 10, 10])
    expect(boxAt(project, 'Inner', 1000)).toEqual([150, 0, 10, 10])
  },
  'text.json': (project) => {
    const lines = ['Hello', 'World'].map((name) => named(project, name))
    const origins = lines.map((line) =>
      applyMatrix(getNodeWorldMatrix(project, line.id), { x: 0, y: 0 }),
    )
    expect(origins.map((point) => [round(point.x), round(point.y)])).toEqual([
      [100, 50],
      [100, 80],
    ])
    expect(lines[0]).toMatchObject({ fontFamily: 'Inter', fontWeight: 700, textAnchor: 'middle' })
    expect(lines[0].fill).toEqual({ kind: 'solid', color: '#3333cc' })
  },
  'animated-anchor.json': (project) => {
    // players keep the anchor a(t) at the position (100, 100) while it moves and turns
    const id = named(project, 'Spin').id
    // the keys' ease (0.33, 0)–(0.67, 1) is symmetric: at half time, half way
    for (const [frame, eased] of [
      [0, 0],
      [15, 0.5],
      [30, 1],
    ]) {
      const shown = displayProjectAt(project, (frame * 1000) / 30)
      const point = applyMatrix(getNodeWorldMatrix(shown, id), { x: 10 * eased, y: 10 * eased })
      expect([round(point.x), round(point.y)]).toEqual([100, 100])
    }
  },
  'masks.json': (project) => {
    expect(boxAt(project, 'Masked Mask', 0)).toEqual([50, 50, 50, 50])
    expect(boxAt(project, 'Masked Mask', 500)).toEqual([37.5, 37.5, 100, 100])
    expect(boxAt(project, 'Masked Mask', 1000)).toEqual([25, 25, 150, 150])
  },
  'track-matte.json': (project) => {
    expect(project.rootIds).toHaveLength(1)
    const group = project.nodes[project.rootIds[0]]
    expect(group).toMatchObject({ type: 'group', clip: true })
    expect(boxAt(project, 'Circle matte', 0)).toEqual([40, 40, 120, 120])
  },
  'composite.json': (project) => {
    // the null parent moves its children 40 px right over frames 0..30
    expect(boxAt(project, 'Ground', 1000)).toEqual([0, 0, 200, 200])
    const caption = named(project, 'Caption')
    const origin = applyMatrix(getNodeWorldMatrix(displayProjectAt(project, 1000), caption.id), {
      x: 0,
      y: 0,
    })
    expect([round(origin.x), round(origin.y)]).toEqual([60, 190])
    expect(boxAt(project, 'Badge matte', 1000)).toEqual([100, 60, 80, 80])
    expect(opacityAt(project, 'Badge fill', 0)).toBe(0)
    expect(opacityAt(project, 'Badge fill', 600)).toBe(1)
  },
}

describe('Lottie import corpus', () => {
  it('every corpus file imports, draws as a player draws it and round-trips', () => {
    expect(files.length).toBeGreaterThan(0)
    for (const name of files) {
      const imported = importLottie(load(name))
      const { project } = imported
      expect(project.rootIds.length, name).toBeGreaterThan(0)
      PLAYER[name]?.(project)
      const exported = exportLottie(project)
      if (exported.warnings.length > 0) continue
      const again = importLottie(exported.lottie).project
      const times = [0, project.duration / 2, project.duration - 1000 / project.fps]
      for (const time of times)
        expect(drawing(again, time), `${name} at ${time} ms`).toEqual(drawing(project, time))
    }
  })
})
