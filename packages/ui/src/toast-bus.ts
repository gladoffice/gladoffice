// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Every editor's toast bus (docs/spec/shell.md, One editor toast): callers anywhere in an
 * editor call `showToast`; the one mounted `svelte/ToastHost.svelte` shows it. Kept apart from
 * the component so callers in plain modules do not import Svelte. An editor frame has its
 * own emitter; the SVG tabs, in the shell page, share one host there. */

export interface ToastData {
  text: string
  /** info: a notice, shown as long as an error */
  kind: 'success' | 'error' | 'info'
  /** what an error toast's Copy error details reports (its stack); else the text */
  error?: unknown
  /** one button such as Undo: it runs `onClick` and closes the toast */
  action?: { label: string; onClick: () => void }
  /** how long it shows, in ms, instead of its kind's time */
  duration?: number
  /** true once its action no longer fits, which closes it; read in an effect */
  stale?: () => boolean
}

/** An error toast's Copy error details button (docs/spec/quality.md, Bug reports): the editor
 * hands ToastHost `@gladoffice/platform/error-report`'s check and copy, so the host's chunk
 * imports nothing that an editor's first open holds elsewhere. */
export interface ToastReport {
  label: string
  /** false also for an error about the user's own input */
  can: (error: unknown) => boolean
  copy: (error: unknown) => void
}

let emit: ((toast: ToastData) => void) | null = null
let load: (() => void) | null = null
let waiting: ToastData | null = null

/** Registered by ToastHost as it starts, which shows the toast that loaded it; null while
 * unmounted. */
export function setToastEmitter(fn: ((toast: ToastData) => void) | null): void {
  emit = fn
  if (fn && waiting) fn(waiting)
  waiting = null
}

/** How an editor loads its host on the first toast (`lazyToastHost`): no first open holds
 * it. Called once; the latest toast waits for the host, also one sent before the editor
 * registered its loader (a template's missing pictures, reported before it mounts). A loader
 * set again after a failed load (`retry`) waits for the next toast instead. */
export function setToastLoader(fn: (() => void) | null, retry = false): void {
  load = fn
  if (fn && waiting && !retry) {
    load = null
    fn()
  }
}

export function showToast(
  text: string,
  kind: ToastData['kind'] = 'success',
  error?: unknown,
  more: Pick<ToastData, 'action' | 'duration' | 'stale'> = {},
): void {
  const toast = { text, kind, error, ...more }
  if (emit) return emit(toast)
  waiting = toast
  const run = load
  load = null
  run?.()
}
