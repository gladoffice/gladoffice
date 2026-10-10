// SPDX-License-Identifier: Apache-2.0
import { stepRow } from './spread';

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return !!target.closest(
    'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [role="slider"], [role="spinbutton"]',
  );
}
export function hasKeyboardOwner(
  event: KeyboardEvent,
  dialogOpen = false,
  includeEditable = true,
): boolean {
  return (
    event.defaultPrevented ||
    event.isComposing ||
    event.keyCode === 229 ||
    dialogOpen ||
    (includeEditable && isEditableTarget(event.target)) ||
    (event.target instanceof Element &&
      !!event.target.closest(
        'dialog[open], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="tree"], [data-pdf-keyboard-owner]',
      ))
  );
}
interface NavigationContext {
  pageCount: number;
  currentPage: number;
  facing: boolean;
  editing: boolean;
  dialogOpen: boolean;
  viewportHeight: number;
}
export type NavigationAction =
  | { kind: 'page'; page: number; focusThumbnail?: boolean }
  | { kind: 'scroll'; delta: number }
  | { kind: 'edge'; edge: 'start' | 'end' };
export function navigationAction(
  event: KeyboardEvent,
  context: NavigationContext,
): NavigationAction | null {
  if (
    !context.pageCount ||
    context.editing ||
    hasKeyboardOwner(event, context.dialogOpen) ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey
  )
    return null;
  const target = event.target instanceof Element ? event.target : null;
  const thumbnails = !!target?.closest('[data-testid="pages-panel"]');
  const { key } = event;
  if (event.shiftKey && key !== ' ') return null;
  if (
    key === 'ArrowLeft' ||
    key === 'ArrowRight' ||
    (thumbnails && (key === 'ArrowUp' || key === 'ArrowDown'))
  ) {
    return {
      kind: 'page',
      page: stepRow(
        context.pageCount,
        context.facing,
        context.currentPage,
        key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1,
      ),
      ...(thumbnails ? { focusThumbnail: true } : {}),
    };
  }
  if (
    key === ' ' &&
    target?.closest(
      'button, a[href], [role="button"], [role="checkbox"], [role="radio"], [role="switch"]',
    )
  )
    return null;
  if (key === 'Home' || key === 'End')
    return { kind: 'edge', edge: key === 'Home' ? 'start' : 'end' };
  if (key === 'PageUp' || key === 'PageDown' || key === ' ')
    return {
      kind: 'scroll',
      delta:
        Math.max(1, context.viewportHeight * 0.9) *
        (key === 'PageUp' || (key === ' ' && event.shiftKey) ? -1 : 1),
    };
  return null;
}
