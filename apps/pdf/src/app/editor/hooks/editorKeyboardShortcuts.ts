// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
// Modified by GladOffice.
import { letterKey } from '@gladoffice/ui/letter-key';
import type { EditorStore } from '@/engine/text/store/EditorStore';
import { isFocusInContentEditable, isFocusInFormField } from '@/engine/text/util/dom';

interface KeyboardShortcutCallbacks {
  store: EditorStore;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onSelectAll: () => void;
  onEscape: () => void;
  onMergeSelection: () => void;
}

/**
 * An open dialog, menu or picker owns the keyboard: its Escape must reach the native
 * `cancel`, and Delete or Ctrl+Z must not edit the page behind it.
 */
function ownedElsewhere(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || document.querySelector('dialog[open]')) return true;
  return (
    e.target instanceof Element &&
    !!e.target.closest(
      '[role="dialog"], [role="alertdialog"], [role="menu"], [data-pdf-keyboard-owner]',
    )
  );
}

/** Bind every editor-level keyboard shortcut to `window` for the session. */
export function listenEditorKeyboardShortcuts(cbs: KeyboardShortcutCallbacks) {
  const {
    store,
    onUndo,
    onRedo,
    onSave,
    onDelete,
    onDuplicate,
    onSelectAll,
    onEscape,
    onMergeSelection,
  } = cbs;

  function onMetaKey(e: KeyboardEvent) {
    const meta = e.ctrlKey || e.metaKey;
    // Ctrl+Alt is AltGr on some systems: it types a letter (Polish ż)
    if (!meta || e.altKey || ownedElsewhere(e)) return;
    switch (letterKey(e)) {
      case 'z':
        // Form fields (Find/Replace/password) keep their NATIVE undo.
        if (isFocusInFormField()) return;
        // Blur an active editable before history so the overlay sync
        // effect can rewrite the DOM from the reverted model.
        if (isFocusInContentEditable()) (document.activeElement as HTMLElement | null)?.blur();
        if (e.shiftKey) {
          e.preventDefault();
          onRedo();
        } else {
          e.preventDefault();
          onUndo();
        }
        return;
      case 'y':
        if (isFocusInFormField()) return;
        if (isFocusInContentEditable()) (document.activeElement as HTMLElement | null)?.blur();
        e.preventDefault();
        onRedo();
        return;
      case 's':
        e.preventDefault();
        // Commit the in-progress edit first: blur bakes the pending
        // text + wrap reflow, otherwise the download misses them.
        if (isFocusInContentEditable()) (document.activeElement as HTMLElement | null)?.blur();
        onSave();
        return;
      case 'd':
        // No focus guard: duplicate must work while a run's editable is
        // focused.
        e.preventDefault();
        if (store.selection.value.runIds.length === 0) return;
        onDuplicate();
        return;
      case 'a':
        // Guard covers contenteditable AND Find/password inputs (dom.ts).
        if (isFocusInContentEditable()) return;
        e.preventDefault();
        onSelectAll();
        return;
      // c / x / v are deliberately NOT handled here, and neither are f (the viewer's
      // Find bar takes it) and g: the PDF editor has no find-next of its own, so the
      // browser keeps it (docs/spec/pdf-reading-ui.md, Edit-mode keys).
      case 'm':
        if (store.selection.value.runIds.length < 2) return;
        e.preventDefault();
        if (isFocusInContentEditable()) (document.activeElement as HTMLElement | null)?.blur();
        onMergeSelection();
        return;
      default:
        return;
    }
  }

  function onPlainKey(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey || ownedElsewhere(e)) return;
    // ? / F1 (no shortcut overlay) and F3 (no find-next) stay the browser's.
    if (e.key === 'Escape') {
      if (isFocusInContentEditable()) return;
      e.preventDefault();
      onEscape();
      return;
    }
    if (e.key === 'Delete') {
      if (isFocusInContentEditable()) return;
      const sel = store.selection.value;
      if (sel.runIds.length === 0 && sel.imageIds.length === 0) return;
      e.preventDefault();
      onDelete();
      return;
    }
  }

  window.addEventListener('keydown', onMetaKey);
  window.addEventListener('keydown', onPlainKey);
  return () => {
    window.removeEventListener('keydown', onMetaKey);
    window.removeEventListener('keydown', onPlainKey);
  };
}
