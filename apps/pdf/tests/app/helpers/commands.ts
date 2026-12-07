// SPDX-License-Identifier: Apache-2.0
// Component tests select controls only by their `data-command` (the coverage id from
// docs/testing/coverage/pdf.json), never by label text, DOM position or styling class.
import { waitFor } from '@testing-library/dom';
import { flushSync } from 'svelte';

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

/**
 * Picks the standard colour `name` ('Green', 'Dark Blue'…) in the shared colour field `well`,
 * as the user does: opens its palette and clicks the swatch (docs/spec/shell.md, Colours are
 * the shared picker).
 */
export async function pickColor(well: HTMLElement, name: string) {
  flushSync(() => well.click());
  // the palette loads on first open
  const swatch = await waitFor(() => {
    const cell = well
      .closest('.menu-select')
      ?.querySelector<HTMLElement>(`.gcp-standard-row [aria-label="${name}"]`);
    if (!cell) throw new Error(`no standard colour ${name}`);
    return cell;
  });
  flushSync(() => swatch.click());
}

/**
 * Picks `value` in the shared Select whose data-command is `id`, as the user does: opens its
 * list and clicks the option (docs/spec/shell.md, Selects are our own). A LazySelect field
 * loads its Select at that click and then opens the list, so the option is awaited.
 */
export async function pickOption(id: string, value: string, root: ParentNode = document) {
  flushSync(() => command(id, root).click());
  const option = await waitFor(() => {
    const row = command(id, root)
      .closest('.menu-select')
      ?.querySelector<HTMLElement>(`[role="option"][data-value="${value}"]`);
    if (!row) throw new Error(`no option ${value} in data-command="${id}"`);
    return row;
  });
  flushSync(() => option.click());
}
