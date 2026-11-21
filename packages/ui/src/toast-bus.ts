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
}

let emit: ((toast: ToastData) => void) | null = null

/** Registered by ToastHost on mount; null while unmounted. */
export function setToastEmitter(fn: ((toast: ToastData) => void) | null): void {
  emit = fn
}

export function showToast(
  text: string,
  kind: ToastData['kind'] = 'success',
  error?: unknown,
  more: Pick<ToastData, 'action' | 'duration'> = {},
): void {
  emit?.({ text, kind, ...(error === undefined ? {} : { error }), ...more })
}
