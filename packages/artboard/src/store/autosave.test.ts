import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAutosave } from './autosave'
import { createDocument } from '../utils/factory'
import type { ArtboardDocument } from '../types'

/** Minimal stand-in for the zustand store the coordinator talks to. */
function makeStore(doc: ArtboardDocument) {
  let state = {
    dirty: false,
    doc,
    markSaved: () => {
      state = { ...state, dirty: false }
    },
  }
  const listeners = new Set<(s: typeof state, p: typeof state) => void>()
  return {
    getState: () => state,
    subscribe: (l: (s: typeof state, p: typeof state) => void) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    /** test helper — apply a change and notify subscribers */
    edit(name: string) {
      const prev = state
      state = { ...state, dirty: true, doc: { ...state.doc, name } }
      listeners.forEach((l) => l(state, prev))
    },
  }
}

describe('autosave coordinator', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('debounces and saves once after the delay, then marks the doc saved', () => {
    const store = makeStore(createDocument({ width: 100, height: 100 }))
    const onSave = vi.fn()
    createAutosave(store, onSave, 1500)

    store.edit('edited')
    expect(onSave).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1499)
    expect(onSave).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave).toHaveBeenCalledWith(store.getState().doc)
    expect(store.getState().dirty).toBe(false)
  })

  it('coalesces rapid edits into a single save', () => {
    const store = makeStore(createDocument({ width: 100, height: 100 }))
    const onSave = vi.fn()
    createAutosave(store, onSave, 1000)

    for (let i = 0; i < 5; i++) {
      store.edit(`e${i}`)
      vi.advanceTimersByTime(200) // each shorter than the debounce
    }
    expect(onSave).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1000)
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it('flush() saves immediately and cancels the pending timer (no double write)', () => {
    const store = makeStore(createDocument({ width: 100, height: 100 }))
    const onSave = vi.fn()
    const a = createAutosave(store, onSave, 1500)

    store.edit('x')
    a.flush()
    expect(onSave).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(5000)
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it('dispose() flushes a pending save then stops listening (no data loss on unmount)', () => {
    const store = makeStore(createDocument({ width: 100, height: 100 }))
    const onSave = vi.fn()
    const a = createAutosave(store, onSave, 1500)

    store.edit('y') // edit within the debounce window
    a.dispose() // component unmounts before the timer fires
    expect(onSave).toHaveBeenCalledTimes(1)

    store.edit('z') // changes after dispose are ignored
    vi.advanceTimersByTime(5000)
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it('never saves when there are no unsaved changes', () => {
    const store = makeStore(createDocument({ width: 100, height: 100 }))
    const onSave = vi.fn()
    const a = createAutosave(store, onSave, 1500)

    a.flush()
    a.dispose()
    expect(onSave).not.toHaveBeenCalled()
  })
})
