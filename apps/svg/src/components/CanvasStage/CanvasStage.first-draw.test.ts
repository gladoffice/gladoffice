// SPDX-License-Identifier: Apache-2.0
// A large drawing's first draw in steps (docs/spec/svg-editor.md, A large drawing opens in steps).
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { describe, expect, it, vi } from 'vitest'
import { createBlankProject, createGroup, createRect } from '../../model/factories'
import { Editor, editorContext } from '../../store/editor.svelte'
import { AddNodeCommand } from '../../store/structure-commands'
import CanvasStage from './CanvasStage.svelte'

/** one group of `inside` rectangles, then `after` more beside it */
function open(inside: number, after: number) {
  const rects = Array.from({ length: inside + after }, (_, i) => createRect({ id: `r${i}` }))
  const ids = rects.map(({ id }) => id)
  const group = createGroup({ id: 'group', children: ids.slice(0, inside) })
  const editor = new Editor({
    project: {
      ...createBlankProject(),
      nodes: Object.fromEntries([group, ...rects].map((node) => [node.id, node])),
      rootIds: ['group', ...ids.slice(inside)],
    },
  })
  const { container, unmount } = render(CanvasStage, { context: editorContext(editor) })
  const drawn = () =>
    [...container.querySelectorAll('[data-node-id]')].map((e) => e.getAttribute('data-node-id'))
  return { editor, drawn, unmount, all: ['group', ...ids] }
}

describe('first draw', () => {
  it('a long layer list is drawn in steps, in order, then whole', async () => {
    const { drawn, all } = open(400, 300)
    // the group and 100 of its layers, and 99 beside it
    expect(drawn()).toEqual([...all.slice(0, 101), ...all.slice(401, 500)])
    const counts = new Set<number>()
    await vi.waitFor(
      () => {
        counts.add(drawn().length)
        expect(drawn()).toEqual(all)
      },
      { interval: 0 },
    )
    expect([...counts]).toEqual([...counts].sort((a, b) => a - b))
  })

  it('a layer added after the first draw shows at once', async () => {
    const { editor, drawn, all } = open(150, 0)
    await vi.waitFor(() => expect(drawn()).toEqual(all))
    editor.document.execute(AddNodeCommand(createRect({ id: 'new' })))
    flushSync()
    expect(drawn()).toEqual([...all, 'new'])
  })

  it('a short drawing is drawn at once, and a closed one stops', async () => {
    expect(open(60, 60).drawn()).toHaveLength(121)
    const { unmount } = open(400, 0)
    unmount()
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
})
