// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Toast event bus, split from the ToastHost component so this module has no
 * component exports: React Fast Refresh replaces mixed-export modules wholesale,
 * which strands callers (file-actions) on a stale emitter during dev HMR. */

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
