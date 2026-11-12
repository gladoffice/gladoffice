// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it } from 'vitest'
import { Editor } from './editor.svelte'

let editor = new Editor()
beforeEach(() => {
  editor = new Editor()
})

describe('node edit store', () => {
  beforeEach(() => {
    editor.nodeEdit.clear()
  })

  it('starts with no selected anchor', () => {
    expect(editor.nodeEdit.selected).toEqual([])
  })

  it('select replaces the selection', () => {
    editor.nodeEdit.select([{ nodeId: 'a', subpath: 0, index: 0 }])
    editor.nodeEdit.select([{ nodeId: 'a', subpath: 0, index: 2 }])

    expect(editor.nodeEdit.selected).toEqual([{ nodeId: 'a', subpath: 0, index: 2 }])
  })

  it('select with additive adds without duplicating', () => {
    editor.nodeEdit.select([{ nodeId: 'a', subpath: 0, index: 0 }])
    editor.nodeEdit.select(
      [
        { nodeId: 'a', subpath: 0, index: 0 },
        { nodeId: 'a', subpath: 0, index: 1 },
      ],
      true,
    )

    expect(editor.nodeEdit.selected).toEqual([
      { nodeId: 'a', subpath: 0, index: 0 },
      { nodeId: 'a', subpath: 0, index: 1 },
    ])
  })

  it('keeps the same anchor index of different nodes and subpaths apart', () => {
    editor.nodeEdit.select([
      { nodeId: 'a', subpath: 0, index: 1 },
      { nodeId: 'b', subpath: 0, index: 1 },
      { nodeId: 'a', subpath: 1, index: 1 },
    ])

    expect(editor.nodeEdit.selected).toHaveLength(3)
  })

  it('toggle adds a missing anchor and removes a selected one', () => {
    const ref = { nodeId: 'a', subpath: 0, index: 3 }
    editor.nodeEdit.toggle(ref)
    expect(editor.nodeEdit.selected).toEqual([ref])

    editor.nodeEdit.toggle({ ...ref })
    expect(editor.nodeEdit.selected).toEqual([])
  })

  it('clear empties the selection', () => {
    editor.nodeEdit.select([{ nodeId: 'a', subpath: 0, index: 0 }])
    editor.nodeEdit.clear()

    expect(editor.nodeEdit.selected).toEqual([])
  })
})
