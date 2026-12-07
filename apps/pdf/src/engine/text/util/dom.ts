// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
// Modified by GladOffice.
import { isEditableTarget } from '@gladoffice/ui/editable-target';

/** the open list of the shared Select, whose keys (letters, Escape, Enter) are its own */
const inSelectList = (el: Element | null): boolean => !!el?.closest('[role="listbox"]');

/** True when focus is in a typing surface (contenteditable, input, a select, etc). */
export function isFocusInContentEditable(): boolean {
  return isEditableTarget(document.activeElement) || inSelectList(document.activeElement);
}

// True when focus is in a FORM field (Find/Replace/password inputs, a select: native, or the
// shared Select's trigger or open list) as opposed to a run's contenteditable.
export function isFocusInFormField(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    !!el.closest('[role="combobox"], [role="listbox"]')
  );
}
