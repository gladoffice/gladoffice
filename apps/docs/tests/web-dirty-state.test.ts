// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import { createDocsDirtyState } from '../src/web/dirty-state'

it('Docs commands used while opening do not dirty the document', () => {
  const publish = vi.fn()
  const state = createDocsDirtyState(publish)
  state.interact()
  state.report(true)
  expect(publish).not.toHaveBeenCalled()
  state.report(false)
  state.ready()
  expect(publish).toHaveBeenCalledExactlyOnceWith(false)
  expect(state.dirty).toBe(false)
})

it('Docs dirty reporting preserves edits made before the serializer is ready', () => {
  const publish = vi.fn()
  const state = createDocsDirtyState(publish)
  state.interact()
  state.report(true)
  state.ready()
  expect(publish).toHaveBeenCalledExactlyOnceWith(true)
  expect(state.dirty).toBe(true)
  state.report(false)
  state.report(true)
  expect(publish.mock.calls.map(([value]) => value)).toEqual([true, false, true])
})
