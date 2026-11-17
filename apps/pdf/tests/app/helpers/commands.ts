// SPDX-License-Identifier: Apache-2.0
// Component tests select controls only by their `data-command` (the coverage id from
// docs/testing/coverage/pdf.json), never by label text, DOM position or styling class.

/** The control whose data-command is `id` (menus render in popovers, so the document by default). */
export function command<T extends HTMLElement = HTMLButtonElement>(
  id: string,
  root: ParentNode = document,
): T {
  const el = root.querySelector<T>(`[data-command="${id}"]`);
  if (!el) throw new Error(`no control with data-command="${id}"`);
  return el;
}

/** The control whose data-command is `id`, or null when it is not rendered. */
export function queryCommand<T extends HTMLElement = HTMLButtonElement>(
  id: string,
  root: ParentNode = document,
): T | null {
  return root.querySelector<T>(`[data-command="${id}"]`);
}
