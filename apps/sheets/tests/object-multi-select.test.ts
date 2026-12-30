// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Several ranges with the mouse: the objects on the grid.
import { Scene } from '@univerjs/engine-render'
import { expect, it } from 'vitest'

type Select = (this: object, object: object, event: object) => void

it('a click with Ctrl, or with Cmd on a Mac, adds an object to the selection', () => {
  // the library exports the scene that makes its transformer, not the class
  const scene = { _transformer: undefined as undefined | object }
  Scene.prototype.initTransformer.call(scene as never)
  const select = (scene._transformer as { _updateActiveObjectList: Select })._updateActiveObjectList
  for (const [event, count] of [
    [{}, 1],
    [{ ctrlKey: true }, 2],
    [{ metaKey: true }, 2],
  ] as const) {
    const selected = new Map<string, object>()
    const transformer = {
      _selectedObjectMap: selected,
      _getConfig: () => ({}),
      _findGroupObject: (object: object) => object,
      _clearControlMap() {},
      _createControl() {},
    }
    select.call(transformer, { oKey: 'picture' }, {})
    select.call(transformer, { oKey: 'shape' }, event)
    expect(selected.size).toBe(count)
  }
})
