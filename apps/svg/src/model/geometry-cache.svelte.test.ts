// SPDX-License-Identifier: Apache-2.0
// A path's box is measured once per path data: a paint-only edit (a colour drag) or a move
// changes the layer but not its outline (docs/spec/svg-editor.md, Several layers selected).
// The kept outlines are bounded, least recently used first out, and emptied on opening.
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'

const parses = vi.hoisted(() => ({ count: 0 }))
vi.mock('../engine/path', async (importOriginal) => {
  const original = await importOriginal<typeof import('../engine/path')>()
  return {
    ...original,
    pathDataToCubicPaths: (...args: Parameters<typeof original.pathDataToCubicPaths>) => {
      parses.count += 1
      return original.pathDataToCubicPaths(...args)
    },
  }
})

const { makeProject } = await import('../bones/testing')
const { createPath } = await import('./factories')
const { getNodeWorldBBox, outlineCache } = await import('./geometry')
const { Editor } = await import('../store/editor.svelte')
const { enterMode } = await import('../store/mode')
const { CanvasInteraction } = await import('../hooks/CanvasInteraction.svelte')

const budget = outlineCache.budget
afterEach(() => {
  outlineCache.budget = budget
  outlineCache.clear()
})

/** The box of a project of one path with this data. */
function measure(d: string) {
  return getNodeWorldBBox(makeProject({ bones: [], nodes: [createPath({ id: 'p', d })] }), 'p')
}

/** Whether measuring this data parses it again. */
function remeasures(d: string): boolean {
  const before = parses.count
  measure(d)
  return parses.count > before
}

type PointerArgs = Parameters<InstanceType<typeof CanvasInteraction>['onPointerDown']>[0]
function pointer(x: number, y: number, on: Element): PointerArgs {
  return {
    button: 0,
    pointerId: 1,
    clientX: x,
    clientY: y,
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    target: on,
    preventDefault() {},
    stopPropagation() {},
    currentTarget: {
      setPointerCapture() {},
      hasPointerCapture: () => false,
      releasePointerCapture() {},
    },
  } as unknown as PointerArgs
}

describe('measuring paths', () => {
  it('a paint-only edit does not measure a path again', () => {
    const d = 'M0 0 L10 0 L10 7 C 12 9 3 4 0 0 Z'
    const path = createPath({ id: 'p', d })
    let project = makeProject({ bones: [], nodes: [path] })
    const box = getNodeWorldBBox(project, 'p')
    const after = parses.count
    // the colour drag: a new layer object, the same outline
    project = { ...project, nodes: { p: { ...path, fill: { kind: 'solid', color: '#ff0000' } } } }
    expect(getNodeWorldBBox(project, 'p')).toEqual(box)
    expect(parses.count).toBe(after)
    // a new outline is measured
    project = { ...project, nodes: { p: { ...path, d: 'M0 0 L20 0 L20 5 Z' } } }
    expect(getNodeWorldBBox(project, 'p').width).toBe(20)
    expect(parses.count).toBe(after + 1)
  })

  it('a recently used outline outlives older ones', () => {
    const outline = (i: number) => `M${i} 0 L${i + 1} 0 L${i + 1} 1 L${i} 1 Z`
    measure(outline(0))
    measure(outline(1))
    // room for exactly these two
    outlineCache.budget = outlineCache.cost
    measure(outline(0))
    measure(outline(2))
    // 1 went, not 0, which was used last
    expect(remeasures(outline(0))).toBe(false)
    expect(remeasures(outline(1))).toBe(true)
  })

  it('an outline without points still counts against the budget', () => {
    outlineCache.budget = 100
    for (let i = 0; i < 4097; i += 1) measure(`M ${i}`)
    expect(outlineCache.entries.size).toBeLessThanOrEqual(100)
    expect(outlineCache.cost).toBeLessThanOrEqual(100)
  })

  it('an outline larger than the whole budget leaves the others kept', () => {
    const small = 'M0 0 L1 0 L1 1 Z'
    measure(small)
    outlineCache.budget = outlineCache.cost + 10
    const huge = 'M0 0 ' + Array.from({ length: 40 }, (_, i) => `L${i} ${i % 3}`).join(' ')
    measure(huge)
    expect(outlineCache.entries.has(huge)).toBe(false)
    expect(remeasures(small)).toBe(false)
  })

  it('4,097 paths measured twice in turn are measured once', () => {
    const outlines = Array.from({ length: 4097 }, (_, i) => `M${i} 0 L${i + 3} 0 L${i} 4 Z`)
    outlines.forEach(measure)
    const before = parses.count
    outlines.forEach(measure)
    expect(parses.count).toBe(before)
  })

  it('moving a path does not measure it again', () => {
    const d = 'M0 0 L100 0 L100 80 C 120 90 30 40 0 0 Z'
    const editor = new Editor({
      project: { ...makeProject({ bones: [], nodes: [createPath({ id: 'p', d })] }) },
    })
    enterMode(editor, 'design')
    const svg = {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    } as unknown as SVGSVGElement
    let interaction!: InstanceType<typeof CanvasInteraction>
    const cleanup = $effect.root(() => {
      interaction = new CanvasInteraction(
        editor,
        () => undefined,
        () => svg,
        () => editor.displayProject,
      )
    })
    const on = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    on.setAttribute('data-node-id', 'p')
    const before = parses.count
    interaction.onPointerDown(pointer(50, 20, on))
    for (let step = 1; step < 12; step += 1) {
      interaction.onPointerMove(pointer(50 + step * 10, 20 + step * 5, on))
      // the selection box follows the move on each frame
      getNodeWorldBBox(editor.displayProject, 'p')
    }
    interaction.onPointerUp(pointer(160, 75, on))
    flushSync()
    cleanup()
    expect(editor.document.project.nodes.p!.transform.x).not.toBe(0)
    // measured once: a move changes the transform, never the outline
    expect(parses.count).toBe(before + 1)
  })

  it('opening a document empties the outlines', () => {
    measure('M0 0 L20 0 L0 3 Z')
    expect(outlineCache.entries.size).toBe(1)
    new Editor().document.replaceProject(makeProject({ bones: [], nodes: [] }), true)
    expect([outlineCache.entries.size, outlineCache.cost]).toEqual([0, 0])
  })
})
