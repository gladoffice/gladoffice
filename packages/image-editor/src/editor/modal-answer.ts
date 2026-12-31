// SPDX-License-Identifier: Apache-2.0
// Only on-use parts open a standalone modal: in the long-actions chunk, out of the first open
// (apps/web/config/shared-helpers.ts, imageOnUse).
import { closeDialog } from './context'
import type { EditorState } from './state.svelte'

/** Standalone modals use the same request slot. Replacing it aborts the modal's own UI. */
export async function modalAnswer<T>(
  ed: EditorState,
  open: (signal: AbortSignal) => Promise<T | null>,
) {
  if (ed.lifetime.signal.aborted) return null
  closeDialog(ed, 'cancel')
  const stop = new AbortController()
  const request = {
    props: {},
    holdsTurn: ed.queue.running,
    awaited: ed.queue.running,
    replaced: () => stop.abort(),
  }
  ed.dialog = request
  try {
    return await open(stop.signal)
  } finally {
    ed.dismissDialog(request)
  }
}
