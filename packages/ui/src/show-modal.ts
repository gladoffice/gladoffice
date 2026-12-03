// SPDX-License-Identifier: Apache-2.0

/**
 * Opens a `<dialog>` while `wanted` holds (docs/spec/shell.md, UI consistency): one
 * `showModal()`, after setting `returnValue` to `cancel`, so Escape (a close without a
 * value) answers that and never an earlier answer. With `close`, a dialog no longer wanted
 * closes. True when it opened just now. Fits a `$effect`. Apart from `@gladoffice/ui/modal`
 * on purpose: the shell's first paint opens its questions with it, and the modal contract
 * loads with the editors (apps/web/config/shared-helpers.ts).
 */
export function showModalWhen(
  dialog: HTMLDialogElement | undefined,
  wanted: unknown,
  options: { cancel?: string; close?: boolean } = {},
): boolean {
  if (!dialog) return false
  if (!wanted) {
    if (options.close && dialog.open) dialog.close()
    return false
  }
  if (dialog.open) return false
  if (options.cancel !== undefined) dialog.returnValue = options.cancel
  dialog.showModal()
  return true
}
