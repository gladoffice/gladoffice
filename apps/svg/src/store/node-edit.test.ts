import { beforeEach, describe, expect, it } from 'vitest'
import { useNodeEditStore } from './node-edit'

describe('node edit store', () => {
  beforeEach(() => {
    useNodeEditStore.getState().clear()
  })

  it('starts with no selected anchor', () => {
    expect(useNodeEditStore.getState().selected).toEqual([])
  })

  it('select replaces the selection', () => {
    useNodeEditStore.getState().select([{ nodeId: 'a', subpath: 0, index: 0 }])
    useNodeEditStore.getState().select([{ nodeId: 'a', subpath: 0, index: 2 }])

    expect(useNodeEditStore.getState().selected).toEqual([{ nodeId: 'a', subpath: 0, index: 2 }])
  })

  it('select with additive adds without duplicating', () => {
    useNodeEditStore.getState().select([{ nodeId: 'a', subpath: 0, index: 0 }])
    useNodeEditStore.getState().select([
      { nodeId: 'a', subpath: 0, index: 0 },
      { nodeId: 'a', subpath: 0, index: 1 },
    ], true)

    expect(useNodeEditStore.getState().selected).toEqual([
      { nodeId: 'a', subpath: 0, index: 0 },
      { nodeId: 'a', subpath: 0, index: 1 },
    ])
  })

  it('keeps the same anchor index of different nodes and subpaths apart', () => {
    useNodeEditStore.getState().select([
      { nodeId: 'a', subpath: 0, index: 1 },
      { nodeId: 'b', subpath: 0, index: 1 },
      { nodeId: 'a', subpath: 1, index: 1 },
    ])

    expect(useNodeEditStore.getState().selected).toHaveLength(3)
  })

  it('toggle adds a missing anchor and removes a selected one', () => {
    const ref = { nodeId: 'a', subpath: 0, index: 3 }
    useNodeEditStore.getState().toggle(ref)
    expect(useNodeEditStore.getState().selected).toEqual([ref])

    useNodeEditStore.getState().toggle({ ...ref })
    expect(useNodeEditStore.getState().selected).toEqual([])
  })

  it('clear empties the selection', () => {
    useNodeEditStore.getState().select([{ nodeId: 'a', subpath: 0, index: 0 }])
    useNodeEditStore.getState().clear()

    expect(useNodeEditStore.getState().selected).toEqual([])
  })
})
