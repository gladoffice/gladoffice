// SPDX-License-Identifier: Apache-2.0
// Canvas hit areas (docs/spec/svg-editor.md, Look): every handle sits on a larger
// transparent target that names the same handle, sized in screen pixels.
import { render } from '@testing-library/svelte'
import { afterEach, describe, expect, it } from 'vitest'
import { parseEditablePath } from '../../engine/path-edit'
import { createBlankProject, createShape } from '../../model/factories'
import type { Matrix } from '../../model/geometry'
import { loadShapeKit } from '../../shapes/lazy.svelte'
import type { DisplayedBone } from '../../store/editor.svelte'
import { Editor, editorContext } from '../../store/editor.svelte'
import BoneOverlay from './BoneOverlay.svelte'
import NodeEditOverlay from './NodeEditOverlay.svelte'
import SelectionOverlay from './SelectionOverlay.svelte'
import ShapeAdjustHandles from './ShapeAdjustHandles.svelte'

const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
const ZOOM = 2

afterEach(() => document.body.replaceChildren())

const number = (element: Element | null, name: string) => Number(element?.getAttribute(name))

function selection(width: number, height: number, coarse = false) {
  const { container } = render(SelectionOverlay, {
    props: { bbox: { x: 10, y: 10, width, height }, zoom: ZOOM, coarse },
  })
  return container
}

function nodeOverlay(coarse = false) {
  const path = parseEditablePath('M0 0 C20 0 40 20 60 20 L60 80')!
  const { container } = render(NodeEditOverlay, {
    props: {
      paths: [{ nodeId: 'p', path, matrix: IDENTITY }],
      selected: [{ nodeId: 'p', subpath: 0, index: 0 }],
      zoom: ZOOM,
      coarse,
    },
    context: editorContext(new Editor()),
  })
  return container
}

function bone(id: string, ikTarget = false): DisplayedBone {
  return {
    id,
    origin: { x: 100, y: 100 },
    tip: { x: ikTarget ? 100 : 200, y: 100 },
    world: IDENTITY,
    ikTarget,
    inIk: false,
  }
}

function bones(coarse = false) {
  const { container } = render(BoneOverlay, {
    props: { bones: [bone('arm'), bone('goal', true)], accentIds: [], zoom: ZOOM, coarse },
  })
  return container
}

/** A selected arrow's two yellow handles, once the gallery has loaded. */
async function adjustHandles(coarse: boolean) {
  const kit = await loadShapeKit()
  const { d } = kit.shapeOutline('arrow-right', 100, 60)
  const project = createBlankProject()
  project.nodes.s = createShape({ id: 's', shapeId: 'arrow-right', width: 100, height: 60, d })
  project.rootIds = ['s']
  const editor = new Editor()
  editor.document.replaceProject(project, true)
  editor.selection.select(['s'])
  const { container } = render(ShapeAdjustHandles, {
    props: { project, zoom: ZOOM, coarse, toProjectPoint: (x: number, y: number) => ({ x, y }) },
    context: editorContext(editor),
  })
  return container
}

/** The transparent target of a bone part, and the part it names. */
function boneHit(container: HTMLElement, id: string, part: string) {
  const hit = [...container.querySelectorAll('.canvas-hit')].find((element) => {
    const named = element.closest('[data-bone-part]')
    return (
      named?.getAttribute('data-bone-id') === id && named.getAttribute('data-bone-part') === part
    )
  })
  if (!hit) throw new Error(`no hit target for the ${part} of ${id}`)
  return hit
}

describe('canvas hit areas', () => {
  it('canvas handles sit on transparent hit targets with their data attributes', () => {
    const box = selection(100, 100)
    const names = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
    for (const name of names) {
      const hit = box.querySelector(`rect.canvas-hit[data-transform-handle="${name}"]`)
      expect(number(hit, 'width')).toBe(24 / ZOOM)
      expect(number(hit, 'height')).toBe(24 / ZOOM)
      expect(box.querySelector(`.selection-handle[data-transform-handle="${name}"]`)).not.toBeNull()
    }
    const rotate = box.querySelector('circle.canvas-hit[data-transform-handle="rotate"]')
    expect(number(rotate, 'r')).toBe(12 / ZOOM)
    // the drawn handles come after every target, so a target never covers a handle
    const order = [...box.querySelectorAll('[data-transform-handle]')].map((element) =>
      element.classList.contains('canvas-hit'),
    )
    expect(order.indexOf(false)).toBe(order.lastIndexOf(true) + 1)

    const node = nodeOverlay()
    const anchorHit = node.querySelector('circle.canvas-hit[data-anchor="p:0:0"]')
    expect(number(anchorHit, 'r')).toBe(11 / ZOOM)
    const drawnAnchor = node.querySelector('.node-edit-anchor[data-anchor="p:0:0"] rect')
    expect(number(drawnAnchor, 'width')).toBe(9 / ZOOM)
    const handleHit = node.querySelector('circle.canvas-hit[data-handle="p:0:0:out"]')
    expect(number(handleHit, 'r')).toBe(10 / ZOOM)
    expect(number(node.querySelector('.node-edit-handle[data-handle="p:0:0:out"]'), 'r')).toBe(
      3.5 / ZOOM,
    )
    const segment = node.querySelector('[data-segment="p:0:0"] .node-edit-hit')
    expect(number(segment, 'stroke-width')).toBe(16 / ZOOM)

    const rig = bones()
    expect(number(boneHit(rig, 'arm', 'joint'), 'r')).toBe(12 / ZOOM)
    expect(number(boneHit(rig, 'arm', 'tip'), 'r')).toBe(12 / ZOOM)
    expect(number(boneHit(rig, 'arm', 'body'), 'stroke-width')).toBe(10 / ZOOM)
    expect(number(boneHit(rig, 'goal', 'joint'), 'r')).toBe(12 / ZOOM)
    // one element per part names it, so a part is found once
    expect(rig.querySelectorAll('[data-bone-id="arm"][data-bone-part="joint"]')).toHaveLength(1)
  })

  it('a coarse pointer raises the canvas hit targets to 44 px', () => {
    const box = selection(100, 100, true)
    expect(number(box.querySelector('rect.canvas-hit[data-transform-handle="se"]'), 'width')).toBe(
      44 / ZOOM,
    )
    expect(
      number(box.querySelector('circle.canvas-hit[data-transform-handle="rotate"]'), 'r'),
    ).toBe(22 / ZOOM)

    const node = nodeOverlay(true)
    expect(number(node.querySelector('circle.canvas-hit[data-anchor="p:0:0"]'), 'r')).toBe(
      22 / ZOOM,
    )
    expect(number(node.querySelector('circle.canvas-hit[data-handle="p:0:0:out"]'), 'r')).toBe(
      22 / ZOOM,
    )
    expect(
      number(node.querySelector('[data-segment="p:0:0"] .node-edit-hit'), 'stroke-width'),
    ).toBe(44 / ZOOM)

    const rig = bones(true)
    for (const [id, part] of [
      ['arm', 'joint'],
      ['arm', 'tip'],
      ['goal', 'joint'],
    ])
      expect(number(boneHit(rig, id, part), 'r')).toBe(22 / ZOOM)
    expect(number(boneHit(rig, 'arm', 'body'), 'stroke-width')).toBe(44 / ZOOM)
  })

  it('a yellow handle has the hit target of the other handles', async () => {
    for (const [coarse, side] of [
      [false, 24],
      [true, 44],
    ] as const) {
      const overlay = await adjustHandles(coarse)
      const hits = [...overlay.querySelectorAll('rect.canvas-hit[data-adjust]')]
      expect(hits).toHaveLength(2)
      for (const hit of hits) {
        expect(number(hit, 'width')).toBe(side / ZOOM)
        expect(number(hit, 'height')).toBe(side / ZOOM)
      }
      expect(number(overlay.querySelector('.shape-adjust-handle'), 'width')).toBe(10 / ZOOM)
      // every target comes before every diamond, so a target never covers another diamond
      const order = [...overlay.querySelectorAll('[data-adjust]')].map((element) =>
        element.classList.contains('canvas-hit'),
      )
      expect(order).toEqual([true, true, false, false])
      document.body.replaceChildren()
    }
  })

  it('a small selection hides the edge handles of its short side', () => {
    const handles = (container: HTMLElement) =>
      [
        ...new Set(
          [...container.querySelectorAll('[data-transform-handle]')].map((element) =>
            element.getAttribute('data-transform-handle'),
          ),
        ),
      ].sort()
    // 15 × 100 at zoom 2: 30 px wide on screen, 200 px high
    expect(handles(selection(15, 100))).toEqual(['e', 'ne', 'nw', 'rotate', 'se', 'sw', 'w'])
    document.body.replaceChildren()
    expect(handles(selection(100, 15))).toEqual(['n', 'ne', 'nw', 'rotate', 's', 'se', 'sw'])
    document.body.replaceChildren()
    // 20 × 20 is 40 px on screen: all eight stay
    expect(handles(selection(20, 20))).toHaveLength(9)
  })
})
