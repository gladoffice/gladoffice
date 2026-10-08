import type { ArtboardDocument } from '../types'
import type { EditorStore } from './editorStore.svelte'

/** Minimal slice of the store the autosave coordinator needs. */
export interface AutosaveStore {
  getState: () => Pick<EditorStore, 'dirty' | 'doc' | 'markSaved'>
  subscribe: (
    listener: (
      state: { dirty: boolean; doc: ArtboardDocument },
      prev: { doc: ArtboardDocument },
    ) => void,
  ) => () => void
}

export interface Autosave {
  /** Save immediately if there are unsaved changes, cancelling any pending debounce. */
  flush: () => void
  /** Flush any pending save, then stop listening. Call on unmount / before a doc switch. */
  dispose: () => void
}

/**
 * Debounced autosave that never drops the last edit. Saving goes through a
 * single `save()` path, so `flush()` (manual save, tab-hide, doc switch) and the
 * debounce timer can't double-write or strand a pending change. `dispose()`
 * flushes before unsubscribing — that closes the data-loss-on-unmount hole.
 */
export function createAutosave(
  store: AutosaveStore,
  onSave: (doc: ArtboardDocument) => void | Promise<void>,
  debounceMs: number,
): Autosave {
  let timer: ReturnType<typeof setTimeout> | null = null

  const save = () => {
    const s = store.getState()
    if (!s.dirty) return
    void onSave(s.doc)
    s.markSaved()
  }

  const flush = () => {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    save()
  }

  const unsub = store.subscribe((s, prev) => {
    if (!s.dirty || s.doc === prev.doc) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      save()
    }, debounceMs)
  })

  return {
    flush,
    dispose: () => {
      unsub()
      flush()
    },
  }
}
