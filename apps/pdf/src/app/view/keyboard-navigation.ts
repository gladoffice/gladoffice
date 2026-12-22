// SPDX-License-Identifier: Apache-2.0
import { isComposing } from '@gladoffice/ui/composing';
import { isEditableTarget as isField } from '@gladoffice/ui/editable-target';
import { stepRow } from './spread';

/** a field (the shared check) or an ARIA text or value widget (docs/spec/editors/pdf.md) */
export function isEditableTarget(target: EventTarget | null): boolean {
  return (
    isField(target) ||
    (target instanceof Element &&
      !!target.closest('[role="textbox"], [role="combobox"], [role="slider"], [role="spinbutton"]'))
  );
}
export function hasKeyboardOwner(
  event: KeyboardEvent,
  dialogOpen = false,
  includeEditable = true,
): boolean {
  return (
    event.defaultPrevented ||
    isComposing(event) ||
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
type NavigationAction =
  | { kind: 'page'; page: number; focusThumbnail?: boolean }
  | { kind: 'scroll'; delta: number }
  | { kind: 'edge'; edge: 'start' | 'end' };
export function navigationAction(
  event: KeyboardEvent,
  context: NavigationContext,
): NavigationAction | null {
  const edgeKey = event.key === 'Home' || event.key === 'End';
  // Edit mode keeps the page keys (Page Up/Down, Home/End, Ctrl+Home/End); a caret in a
  // text run is an editable target, so they stay with the text there.
  const pageKey = edgeKey || event.key === 'PageUp' || event.key === 'PageDown';
  const mod = event.ctrlKey || event.metaKey;
  if (
    !context.pageCount ||
    (context.editing && !pageKey) ||
    hasKeyboardOwner(event, context.dialogOpen) ||
    (mod && !(context.editing && edgeKey)) ||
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
