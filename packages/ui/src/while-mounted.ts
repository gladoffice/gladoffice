// SPDX-License-Identifier: Apache-2.0
import { onDestroy } from 'svelte'

/**
 * `run` for a dialog to call after its save: nothing once the dialog is gone. Closed with
 * Escape while the save runs, it may be open again by its end, and the host's close would then
 * close that new one with what is typed in it. Call it as the component starts.
 */
export function whileMounted(run: () => void): () => void {
  let mounted = true
  onDestroy(() => (mounted = false))
  return () => {
    if (mounted) run()
  }
}
