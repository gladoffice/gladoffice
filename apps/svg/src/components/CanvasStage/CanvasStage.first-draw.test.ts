// SPDX-License-Identifier: Apache-2.0
// A large drawing's first draw in steps (docs/spec/svg-editor.md, A large drawing opens in steps).
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { describe, expect, it, vi } from 'vitest'
import { createBlankProject, createGroup, createRect } from '../../model/factories'
import type { SceneNode } from '../../model/types'
import { Editor, editorContext } from '../../store/editor.svelte'
import { AddNodeCommand } from '../../store/structure-commands'
import CanvasStage from './CanvasStage.svelte'

/** `groups` groups of `inside` rectangles, then `after` more beside them; `all` in drawing order */
function open(groups: number, inside: number, after: number) {
  const nodes: SceneNode[] = []
  const all: string[] = []
  const rects = (count: number) =>
    Array.from({ length: count }, () => {
      const rect = createRect({ id: `r${nodes.length}` })
      nodes.push(rect)
      all.push(rect.id)
      return rect.id
    })
  const rootIds: string[] = []
  for (let g = 0; g < groups; g++) {
    all.push(`g${g}`)
    rootIds.push(`g${g}`)
    nodes.push(createGroup({ id: `g${g}`, children: rects(inside) }))
  }
  rootIds.push(...rects(after))
  const editor = new Editor({
    project: {
      ...createBlankProject(),
      nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
      rootIds,
    },
  })
  const { container } = render(CanvasStage, { context: editorContext(editor) })
  const drawn = () =>
    [...container.querySelectorAll('[data-node-id]')].map((e) => e.getAttribute('data-node-id'))
  return { editor, drawn, all }
}

const slow = { interval: 0, timeout: 20_000 }

describe('first draw', () => {
  it.each([
    ['a long layer list', 1, 900, 700],
    ['many short groups', 200, 7, 0],
  ])('%s: drawn in steps, in order, then whole', async (_, groups, inside, after) => {
    const { drawn, all } = open(groups, inside, after)
    // the first 500 layers of the whole drawing, whatever lists they are in
    expect(drawn()).toEqual(all.slice(0, 500))
    const counts = new Set<number>()
    await vi.waitFor(() => {
      counts.add(drawn().length)
      expect(drawn()).toHaveLength(all.length)
    }, slow)
    expect(drawn()).toEqual(all)
    expect([...counts]).toEqual([...counts].sort((a, b) => a - b))
  })

  it('an edit and its undo during the first draw show at once, and the rest still comes', async () => {
    const { editor, drawn, all } = open(3, 400, 0)
    editor.document.execute(AddNodeCommand(createRect({ id: 'new' })))
    flushSync()
    expect(drawn()).toEqual([...all.slice(0, 500), 'new'])
    editor.document.undo()
    flushSync()
    expect(drawn()).toEqual(all.slice(0, 500))
    await vi.waitFor(() => expect(drawn()).toHaveLength(all.length), slow)
    expect(drawn()).toEqual(all)
  })

  it('a layer added after the first draw shows at once', async () => {
    const { editor, drawn, all } = open(1, 550, 0)
    await vi.waitFor(() => expect(drawn()).toHaveLength(all.length), slow)
    editor.document.execute(AddNodeCommand(createRect({ id: 'new' })))
    flushSync()
    expect(drawn()).toEqual([...all, 'new'])
  })

  it('a turn that took long is not followed by a larger one', async () => {
    const { drawn, all } = open(1, 1_000, 1_000)
    const seen: number[] = []
    // the clock is read before and after each turn: every turn seems to take a second
    const clock = vi
      .spyOn(performance, 'now')
      .mockImplementation(() => 1_000 * seen.push(drawn().length))
    try {
      await vi.waitFor(() => expect(drawn()).toHaveLength(all.length), slow)
    } finally {
      clock.mockRestore()
    }
    expect(seen[0]).toBe(500)
    const added = seen.slice(1).map((count, index) => count - seen[index]!)
    expect(Math.max(...added)).toBeLessThanOrEqual(250)
  })

  it('a short drawing is drawn at once', () => {
    expect(open(1, 200, 200).drawn()).toHaveLength(401)
  })
})
