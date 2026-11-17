// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** The editors' toast bus (Docs and Sheets): callers anywhere in an editor call
 * `showToast`; the one mounted `svelte/ToastHost.svelte` shows it. Kept apart from the
 * component so callers in plain modules do not import Svelte. Each editor runs in its own
 * frame, so this module-level emitter is per editor. */

export interface ToastData {
  text: string
  /** info: a notice, shown as long as an error */
  kind: 'success' | 'error' | 'info'
  /** what an error toast's Copy error details reports (its stack); else the text */
  error?: unknown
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
): void {
  emit?.({ text, kind, ...(error === undefined ? {} : { error }) })
}
