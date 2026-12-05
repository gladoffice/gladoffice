// SPDX-License-Identifier: Apache-2.0
import { flushSync } from 'svelte'
import { describe, expect, it } from 'vitest'
import { CanvasInteraction } from '../hooks/CanvasInteraction.svelte'
import {
  createBlankProject,
  createEllipse,
  createForeign,
  createGroup,
  createImage,
  createLine,
  createRect,
  createText,
} from '../model/factories'
import type { AnimTrack, Project, SceneNode } from '../model/types'
import { forAll, SetNodePropsCommand } from '../store/commands'
import { Editor } from '../store/editor.svelte'
import { GroupCommand } from '../store/structure-commands'
import { exportAnimatedSvg } from './animated-svg-export'
import { exportStaticSvg } from './svg-export'
import { readSvgFile, serializeSvgFile } from './svg-file'

/** The saved file without the editor's metadata, one line: what other apps see. */
function artwork(project: Project): string {
  return serializeSvgFile(project)
    .replace(/\n *<metadata>\s*<gladoffice:svg [\s\S]*?<\/gladoffice:svg>\s*<\/metadata>/, '')
    .replace(/>\n\s*</g, '><')
}

function projectOf(...nodes: SceneNode[]): Project {
  return {
    ...createBlankProject(),
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds: nodes.map((node) => node.id),
  }
}

function track(nodeId: string, property: AnimTrack['property'], from: number, to: number) {
  return {
    id: `${nodeId}-${property}`,
    nodeId,
    property,
    keyframes: [
      { id: 'a', time: 0, value: from, easing: { kind: 'linear' as const } },
      { id: 'b', time: 1000, value: to, easing: { kind: 'linear' as const } },
    ],
  }
}

/** A pointer event as the canvas receives it. */
function pointer(clientX: number, clientY: number, shiftKey = false) {
  return {
    button: 0,
    pointerId: 1,
    clientX,
    clientY,
    shiftKey,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    preventDefault() {},
    stopPropagation() {},
    currentTarget: {
      setPointerCapture() {},
      hasPointerCapture: () => false,
      releasePointerCapture() {},
    },
  } as unknown as Parameters<CanvasInteraction['onPointerDown']>[0]
}

/**
 * Draws one shape with the Ellipse tool on a canvas whose screen size is not the
 * artboard size, so the pointer lands on fractional document coordinates.
 */
function drawEllipse(
  editor: Editor,
  from: [number, number],
  to: [number, number],
  shift: boolean,
): void {
  const svg = {
    getBoundingClientRect: () => ({ left: 3, top: 7, width: 733, height: 419 }),
  } as unknown as SVGSVGElement
  const cleanup = $effect.root(() => {
    const interaction = new CanvasInteraction(
      editor,
      () => undefined,
      () => svg,
      () => editor.displayProject,
    )
    editor.tool.setTool('ellipse')
    interaction.onPointerDown(pointer(...from))
    interaction.onPointerMove(pointer(...to, shift))
    interaction.onPointerUp(pointer(...to, shift))
  })
  flushSync()
  cleanup()
}

const circle = () =>
  createEllipse({ id: 'dot', name: 'Ellipse', rx: 40, ry: 40, transform: { x: 60, y: 70 } })

describe('a circle stays a circle', () => {
  it('a drawn circle saves as a circle and a drawn ellipse as an ellipse', () => {
    const editor = new Editor({ project: createBlankProject() })
    // Shift-drags in all four directions from fractional starting points.
    const drags: Array<[[number, number], [number, number]]> = [
      // This one leaves the two radii one rounding step apart.
      [
        [102.59, 53.71],
        [253.66000000000003, 144.41],
      ],
      [
        [403.7, 301.1],
        [311.9, 199.3],
      ],
      [
        [57.1, 333.3],
        [119.7, 251.9],
      ],
      [
        [611.1, 13.3],
        [517.9, 97.1],
      ],
    ]
    for (const [from, to] of drags) drawEllipse(editor, from, to, true)
    drawEllipse(editor, [20.5, 30.25], [90.5, 60.25], false)

    // a Shift-drag sets ry to rx exactly, whatever the rounding of the drag
    const drawn = Object.values(editor.document.project.nodes)
    const circles = drawn.filter((node) => node.type === 'ellipse' && node.rx === node.ry)
    expect(circles).toHaveLength(drags.length)
    const saved = artwork(editor.document.project)
    expect(saved.match(/<circle /g)).toHaveLength(drags.length)
    expect(saved.match(/<ellipse /g)).toHaveLength(1)
    expect(saved).not.toContain(' transform=')
    // Reopened from the markup alone, the circles are still circles.
    const reopened = readSvgFile(saved, 'drawn.svg').project
    expect(artwork(reopened).match(/<circle /g)).toHaveLength(drags.length)
  })

  it('writes a circle inside a group, with a transform, after Undo and in exports', () => {
    const rotated = createEllipse({
      id: 'turned',
      name: 'Ellipse',
      rx: 10,
      ry: 10,
      transform: { x: 30, y: 30, rotation: 45, anchorX: 0, anchorY: 0 },
    })
    const inner = circle()
    const group = createGroup({ id: 'g', children: [inner.id] })
    const project: Project = {
      ...createBlankProject(),
      nodes: { g: group, [inner.id]: inner, [rotated.id]: rotated },
      rootIds: ['g', rotated.id],
    }
    const saved = artwork(project)
    expect(saved).toMatch(/<g [^>]*><circle fill="#4f8cff" cx="60" cy="70" r="40"\/><\/g>/)
    expect(saved).toMatch(
      /<circle transform="translate\(30 30\) rotate\(45\)" fill="#4f8cff" r="10"\/>/,
    )
    expect(saved).not.toContain('<ellipse')

    // Squash it, then undo: back to a circle.
    const editor = new Editor({ project })
    editor.document.execute(SetNodePropsCommand([inner.id], forAll({ ry: 25 })))
    expect(artwork(editor.document.project)).toContain('<ellipse')
    editor.document.undo()
    expect(artwork(editor.document.project)).not.toContain('<ellipse')

    // Grouping it, then undoing the group, keeps it a circle too.
    editor.document.execute(GroupCommand([rotated.id]))
    expect(artwork(editor.document.project).match(/<circle /g)).toHaveLength(2)
    editor.document.undo()
    expect(artwork(editor.document.project).match(/<circle /g)).toHaveLength(2)

    expect(exportStaticSvg(project)).not.toContain('<ellipse')
  })

  it('keeps an animated circle a circle in the saved file, the animated export and on reopen', () => {
    const dot = circle()
    const project: Project = {
      ...projectOf(dot),
      tracks: [track(dot.id, 'opacity', 1, 0.2), track(dot.id, 'scaleX', 1, 2)],
    }
    // Its radius keyframed through scale on both axes.
    project.tracks.push(track(dot.id, 'scaleY', 1, 2))
    const saved = serializeSvgFile(project)
    expect(saved).toContain('@keyframes')
    expect(saved).toMatch(/<circle [^>]*r="40"\/>/)
    expect(saved).not.toContain('<ellipse')
    expect(exportAnimatedSvg(project, { loop: false })).not.toContain('<ellipse')
    expect(exportStaticSvg(project, 500)).toMatch(/<circle [^>]*scale\(1\.5 1\.5\)[^>]*\/>/)

    const reopened = readSvgFile(saved, 'pulse.svg')
    expect(reopened.fromMetadata).toBe(true)
    expect(serializeSvgFile(reopened.project)).toBe(saved)
  })

  it('writes a circle whose radii differ only below the written precision as a circle', () => {
    const nearly = createEllipse({
      id: 'nearly',
      name: 'Ellipse',
      rx: 0.1 + 0.2,
      ry: 0.3,
      transform: { x: 5, y: 5 },
    })
    expect(artwork(projectOf(nearly))).toMatch(/<circle [^>]*cx="5" cy="5" r="0\.3"\/>/)
  })
})

describe('groups the editor makes', () => {
  it('a new group leaves the fill its contents inherit as a bare <g> would', () => {
    // markup the editor keeps as is paints with the fill it inherits
    const kept = createForeign({ id: 'kept', tag: 'path', markup: '<path d="M0 0H10V10Z"/>' })
    const editor = new Editor({ project: projectOf(kept) })
    editor.document.execute(GroupCommand([kept.id]))
    const group = Object.values(editor.document.project.nodes).find(
      (node) => node.type === 'group',
    )!
    const bare = readSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><g/></svg>',
      'bare.svg',
    ).project
    const imported = Object.values(bare.nodes).find((node) => node.type === 'group')!
    expect(group.fill).toEqual(imported.fill)
    // neither the old blue nor `none`, which would hide the kept markup
    const saved = artwork(editor.document.project)
    expect(saved).not.toContain('#4f8cff')
    expect(saved).not.toContain('fill="none"')
  })
})

describe('clean markup', () => {
  it('folds a pure move into cx/cy or x/y', () => {
    const shapes = [
      createEllipse({ id: 'e', name: 'Ellipse', rx: 4, ry: 2, transform: { x: 10, y: 20 } }),
      createRect({ id: 'r', name: 'Rect', width: 4, height: 2, transform: { x: 10, y: 20 } }),
      createLine({ id: 'l', name: 'Line', x2: 5, y2: 5, transform: { x: 10, y: 20 } }),
      createText({ id: 't', name: 'Text', text: 'Hi', transform: { x: 10, y: 20 } }),
      createImage({ id: 'i', name: 'Image', width: 4, height: 2, transform: { x: 10, y: 20 } }),
    ]
    const saved = artwork(projectOf(...shapes))
    expect(saved).not.toContain('transform=')
    expect(saved).toMatch(/<ellipse [^>]*cx="10" cy="20"/)
    expect(saved).toMatch(/<rect [^>]*x="10" y="20"/)
    expect(saved).toMatch(/<line [^>]*x1="10" y1="20" x2="15" y2="25"/)
    expect(saved).toMatch(/<text [^>]*x="10" y="20"/)
    expect(saved).toMatch(/<image [^>]*x="10" y="20"/)
  })

  it('keeps a move as a transform where something depends on the local coordinates', () => {
    const clipped = createRect({
      id: 'clipped',
      name: 'Rect',
      width: 4,
      height: 4,
      attrs: { 'clip-path': 'url(#c)' },
      transform: { x: 10, y: 20 },
    })
    const graded = createRect({
      id: 'graded',
      name: 'Rect',
      width: 4,
      height: 4,
      fill: {
        kind: 'linear-gradient',
        from: { x: 0, y: 0 },
        to: { x: 4, y: 0 },
        stops: [
          { offset: 0, color: '#000000', opacity: 1 },
          { offset: 1, color: '#ffffff', opacity: 1 },
        ],
      },
      transform: { x: 10, y: 20 },
    })
    const saved = artwork(projectOf(clipped, graded))
    expect(saved.match(/transform="translate\(10 20\)"/g)).toHaveLength(2)
    expect(saved).not.toMatch(/ x="10"/)
  })

  it('leaves the identity parts of other transforms out', () => {
    const rotated = createRect({
      id: 'a',
      name: 'Rect',
      width: 4,
      height: 4,
      transform: { rotation: 30, anchorX: 0, anchorY: 0 },
    })
    const scaled = createRect({
      id: 'b',
      name: 'Rect',
      width: 4,
      height: 4,
      transform: { scaleX: 2, scaleY: 3, anchorX: 2, anchorY: 2 },
    })
    const saved = artwork(projectOf(rotated, scaled))
    expect(saved).toContain('transform="rotate(30)"')
    expect(saved).toContain('transform="translate(2 2) scale(2 3) translate(-2 -2)"')
    expect(saved).not.toMatch(/rotate\(0\)|scale\(1 1\)|skewX\(0\)|translate\(0 0\)/)
  })

  it('does not write default attributes', () => {
    const plain = createRect({ id: 'p', name: 'Rect', width: 4, height: 4 })
    const stroked = createEllipse({
      id: 's',
      name: 'Ellipse',
      rx: 3,
      ry: 3,
      stroke: {
        paint: { kind: 'solid', color: '#000000' },
        width: 2,
        cap: 'butt',
        join: 'miter',
        dash: [],
        dashOffset: 0,
      },
    })
    const saved = artwork(projectOf(plain, stroked))
    expect(saved).not.toMatch(
      /opacity="1"| rx="0"|stroke="none"|stroke-dashoffset="0"|stroke-linecap="butt"|stroke-linejoin="miter"/,
    )
    expect(saved).toContain('<circle fill="#4f8cff" stroke="#000000" stroke-width="2" r="3"/>')
  })

  it('keeps a default stroke part where an ancestor may set another', () => {
    const inner = createRect({
      id: 'inner',
      name: 'Rect',
      width: 4,
      height: 4,
      stroke: {
        paint: { kind: 'solid', color: '#000000' },
        width: 1,
        cap: 'butt',
        join: 'miter',
        dash: [],
        dashOffset: 0,
      },
    })
    const group = createGroup({
      id: 'g',
      children: ['inner'],
      attrs: { 'stroke-linecap': 'round' },
    })
    const project: Project = {
      ...createBlankProject(),
      nodes: { g: group, inner },
      rootIds: ['g'],
    }
    expect(artwork(project)).toMatch(/<rect [^>]*stroke-linecap="butt"/)
  })
})
