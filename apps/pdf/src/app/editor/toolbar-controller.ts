// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
import { selectionActions } from './selection-actions';
import { deriveToolbarState } from '@/engine/text/util/toolbarState';
import { deviceFonts } from '@gladoffice/fonts/device';
import { familyOf } from '@/engine/text/util/fontFamily';
import { ChangeZOrderCommand, type ZOrderMode } from '@/engine/text/commands/ChangeZOrderCommand';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { CompositeCommand } from '@/engine/text/commands/CompositeCommand';
import { MoveTextRunCommand } from '@/engine/text/commands/MoveTextRunCommand';
import { SetImageTransformCommand } from '@/engine/text/commands/SetImageTransformCommand';
import { SetLockCommand } from '@/engine/text/commands/SetLockCommand';
import { AlignParagraphLinesCommand } from '@/engine/text/commands/AlignParagraphLinesCommand';
import {
  TransformImageObjectCommand,
  type ImageTransformMode,
} from '@/engine/text/commands/TransformImageObjectCommand';
import type { EditorStore } from '@/engine/text/store/EditorStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { redoEditorOp, undoEditorOp } from '@/app/document/runDocumentOp';

type AlignMode = 'left' | 'center-h' | 'right' | 'top' | 'middle-v' | 'bottom';

// Everything the contextual `Toolbar` needs, derived from the shared
// `EditorStore`.
export function toolbarController(store: EditorStore) {
  const sel = selectionActions(store);
  const state = store.getState();
  const selection = store.selection.value;
  const documentCanUndo = useHistoryStore.getState().past.length > 0;
  const documentCanRedo = useHistoryStore.getState().future.length > 0;

  const onToggleLock = () => {
    const doc = store.document;
    if (!doc) return;
    const selRuns = new Set(store.selection.value.runIds);
    const selImages = new Set(store.selection.value.imageIds);
    if (selRuns.size === 0 && selImages.size === 0) return;
    let allLocked = true;
    for (const p of doc.loadedPages()) {
      for (const r of p.runs) if (selRuns.has(r.id) && !r.locked) allLocked = false;
      for (const im of p.images) if (selImages.has(im.id) && !im.locked) allLocked = false;
    }
    const nextLocked = !allLocked;
    for (const p of doc.loadedPages()) {
      for (const r of p.runs)
        if (selRuns.has(r.id) && r.locked !== nextLocked) {
          store.dispatch(
            new SetLockCommand({
              pageIndex: p.index,
              runId: r.id,
              locked: nextLocked,
            }),
          );
        }
      for (const im of p.images)
        if (selImages.has(im.id) && im.locked !== nextLocked) {
          store.dispatch(
            new SetLockCommand({
              pageIndex: p.index,
              imageId: im.id,
              locked: nextLocked,
            }),
          );
        }
    }
  };

  const onChangeZOrder = (mode: ZOrderMode) => {
    const doc = store.document;
    if (!doc) return;
    const selRuns = new Set(store.selection.value.runIds);
    const selImages = new Set(store.selection.value.imageIds);
    if (selRuns.size === 0 && selImages.size === 0) return;
    for (const p of doc.loadedPages()) {
      for (const r of p.runs) {
        if (!selRuns.has(r.id)) continue;
        store.dispatch(new ChangeZOrderCommand({ pageIndex: p.index, runId: r.id, mode }));
      }
      for (const im of p.images) {
        if (!selImages.has(im.id)) continue;
        store.dispatch(
          new ChangeZOrderCommand({
            pageIndex: p.index,
            imageId: im.id,
            mode,
          }),
        );
      }
    }
  };

  const onAlign = (mode: AlignMode) => {
    const doc = store.document;
    if (!doc) return;
    const selRuns = new Set(store.selection.value.runIds);
    const selImages = new Set(store.selection.value.imageIds);
    // Single multi-line paragraph + a horizontal mode: align the lines
    // WITHIN that paragraph instead of requiring a 2+ object selection.
    if (
      selRuns.size === 1 &&
      selImages.size === 0 &&
      (mode === 'left' || mode === 'center-h' || mode === 'right')
    ) {
      const runId = [...selRuns][0];
      for (const p of doc.loadedPages()) {
        const run = p.runs.find((r) => r.id === runId);
        if (!run) continue;
        if (AlignParagraphLinesCommand.canAlign(run)) {
          store.dispatch(
            new AlignParagraphLinesCommand({
              pageIndex: p.index,
              runId,
              mode,
            }),
          );
        }
        return;
      }
    }
    if (selRuns.size + selImages.size < 2) return;
    // One gesture must be one undo step, not one per object.
    const moves: Array<MoveTextRunCommand | SetImageTransformCommand> = [];
    for (const p of doc.loadedPages()) {
      const items: Array<{
        kind: 'run' | 'image';
        id: string;
        bounds: { x: number; y: number; width: number; height: number };
      }> = [];
      // Locked objects stay selectable but must never be moved, the
      // same rule every other bulk path applies.
      for (const r of p.runs) {
        if (!selRuns.has(r.id) || r.locked) continue;
        items.push({ kind: 'run', id: r.id, bounds: r.bounds });
      }
      for (const im of p.images) {
        if (!selImages.has(im.id) || im.locked) continue;
        items.push({ kind: 'image', id: im.id, bounds: im.bounds });
      }
      if (items.length < 2) continue;
      const lefts = items.map((it) => it.bounds.x);
      const rights = items.map((it) => it.bounds.x + it.bounds.width);
      const bottoms = items.map((it) => it.bounds.y);
      const tops = items.map((it) => it.bounds.y + it.bounds.height);
      const minLeft = Math.min(...lefts);
      const maxRight = Math.max(...rights);
      const minBottom = Math.min(...bottoms);
      const maxTop = Math.max(...tops);
      const centreX = (minLeft + maxRight) / 2;
      const centreY = (minBottom + maxTop) / 2;
      for (const it of items) {
        const b = it.bounds;
        let dx = 0;
        let dy = 0;
        switch (mode) {
          case 'left':
            dx = minLeft - b.x;
            break;
          case 'right':
            dx = maxRight - (b.x + b.width);
            break;
          case 'center-h':
            dx = centreX - (b.x + b.width / 2);
            break;
          case 'bottom':
            dy = minBottom - b.y;
            break;
          case 'top':
            dy = maxTop - (b.y + b.height);
            break;
          case 'middle-v':
            dy = centreY - (b.y + b.height / 2);
            break;
        }
        if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) continue;
        if (it.kind === 'run') {
          moves.push(
            new MoveTextRunCommand({
              pageIndex: p.index,
              runId: it.id,
              dx,
              dy,
            }),
          );
        } else {
          moves.push(
            new SetImageTransformCommand({
              pageIndex: p.index,
              imageId: it.id,
              nextBounds: {
                x: b.x + dx,
                y: b.y + dy,
                width: b.width,
                height: b.height,
              },
            }),
          );
        }
      }
    }
    if (moves.length === 1) store.dispatch(moves[0]);
    else if (moves.length > 1) store.dispatch(new CompositeCommand(moves));
  };

  const onDistribute = (axis: 'horizontal' | 'vertical') => {
    const doc = store.document;
    if (!doc) return;
    const selRuns = new Set(store.selection.value.runIds);
    const selImages = new Set(store.selection.value.imageIds);
    if (selRuns.size + selImages.size < 3) return;
    // One gesture must be one undo step, not one per object.
    const moves: Array<MoveTextRunCommand | SetImageTransformCommand> = [];
    for (const p of doc.loadedPages()) {
      const items: Array<{
        kind: 'run' | 'image';
        id: string;
        bounds: { x: number; y: number; width: number; height: number };
      }> = [];
      // Locked objects stay selectable but must never be moved, the
      // same rule every other bulk path applies.
      for (const r of p.runs) {
        if (!selRuns.has(r.id) || r.locked) continue;
        items.push({ kind: 'run', id: r.id, bounds: r.bounds });
      }
      for (const im of p.images) {
        if (!selImages.has(im.id) || im.locked) continue;
        items.push({ kind: 'image', id: im.id, bounds: im.bounds });
      }
      if (items.length < 3) continue;
      items.sort((a, b) =>
        axis === 'horizontal' ? a.bounds.x - b.bounds.x : a.bounds.y - b.bounds.y,
      );
      const first = items[0].bounds;
      const last = items[items.length - 1].bounds;
      const totalSize =
        axis === 'horizontal' ? last.x + last.width - first.x : last.y + last.height - first.y;
      const sumSize = items.reduce(
        (acc, it) => acc + (axis === 'horizontal' ? it.bounds.width : it.bounds.height),
        0,
      );
      const gap = (totalSize - sumSize) / (items.length - 1);
      let cursor =
        axis === 'horizontal' ? first.x + first.width + gap : first.y + first.height + gap;
      for (let i = 1; i < items.length - 1; i++) {
        const it = items[i];
        const b = it.bounds;
        let dx = 0;
        let dy = 0;
        if (axis === 'horizontal') {
          dx = cursor - b.x;
          cursor += b.width + gap;
        } else {
          dy = cursor - b.y;
          cursor += b.height + gap;
        }
        if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) continue;
        if (it.kind === 'run') {
          moves.push(
            new MoveTextRunCommand({
              pageIndex: p.index,
              runId: it.id,
              dx,
              dy,
            }),
          );
        } else {
          moves.push(
            new SetImageTransformCommand({
              pageIndex: p.index,
              imageId: it.id,
              nextBounds: {
                x: b.x + dx,
                y: b.y + dy,
                width: b.width,
                height: b.height,
              },
            }),
          );
        }
      }
    }
    if (moves.length === 1) store.dispatch(moves[0]);
    else if (moves.length > 1) store.dispatch(new CompositeCommand(moves));
  };

  const onTransformImage = (mode: ImageTransformMode) => {
    const doc = store.document;
    if (!doc) return;
    const selImages = new Set(store.selection.value.imageIds);
    if (selImages.size === 0) return;
    for (const p of doc.loadedPages()) {
      for (const im of p.images) {
        if (!selImages.has(im.id)) continue;
        store.dispatch(
          new TransformImageObjectCommand({
            pageIndex: p.index,
            imageId: im.id,
            mode,
          }),
        );
      }
    }
  };

  const onChangeCase = (mode: 'upper' | 'lower' | 'title' | 'sentence') => {
    const doc = store.document;
    if (!doc) return;
    const selIds = new Set(store.selection.value.runIds);
    if (selIds.size === 0) return;
    const transform = (s: string): string => {
      switch (mode) {
        case 'upper':
          return s.toUpperCase();
        case 'lower':
          return s.toLowerCase();
        case 'title':
          // \p{L}/u instead of \b\w: ASCII word chars mis-cased accented
          // and non-Latin letters ("elan" with acute became "eLan").
          return s.replace(
            /(^|[^\p{L}\p{N}'])([\p{L}\p{N}][\p{L}\p{N}']*)/gu,
            (_m, sep: string, w: string) => sep + w[0].toUpperCase() + w.slice(1).toLowerCase(),
          );
        case 'sentence':
          return s.replace(/(^\s*\p{L}|[.!?]\s+\p{L})/gu, (m) => m.toUpperCase());
      }
    };
    // One composite = one undo step for the whole selection, and locked
    // runs are exempt like every other bulk mutation.
    const cmds: EditTextCommand[] = [];
    for (const p of doc.loadedPages()) {
      for (const r of p.runs) {
        if (!selIds.has(r.id) || r.locked) continue;
        const next = transform(r.text);
        if (next === r.text) continue;
        cmds.push(
          new EditTextCommand({
            pageIndex: p.index,
            runId: r.id,
            nextText: next,
          }),
        );
      }
    }
    if (cmds.length === 1) store.dispatch(cmds[0]);
    else if (cmds.length > 1) store.dispatch(new CompositeCommand(cmds));
  };

  // Null until the user loads their device fonts, and it must re-render when
  // they do - the italic control's availability is derived from it.
  const localFonts = deviceFonts();

  // The families the open document names, for the font picker's "In this document".
  const documentFamilies = [
    ...new Set(state.pages.flatMap((p) => p.runs.map((r) => familyOf(r.fontId)))),
  ];

  const toolbarState = deriveToolbarState(state.pages, selection, localFonts);

  const selectionAllLocked = (() => {
    const runs = new Set(selection.runIds);
    const images = new Set(selection.imageIds);
    if (runs.size === 0 && images.size === 0) return false;
    for (const p of state.pages) {
      for (const r of p.runs) if (runs.has(r.id) && !r.locked) return false;
      for (const im of p.images) if (images.has(im.id) && !im.locked) return false;
    }
    return true;
  })();

  const canAlignLines = (() => {
    if (selection.runIds.length !== 1 || selection.imageIds.length > 0) return false;
    const run = state.pages.flatMap((p) => p.runs).find((r) => r.id === selection.runIds[0]);
    // Mirrors AlignParagraphLinesCommand.canAlign, which gates on SLOTS: line
    // count enabled the item for paragraphs the command then refused.
    return !!run && (run.paragraphSlotCount ?? 0) >= 2;
  })();

  return {
    state: toolbarState,
    documentFamilies,
    canUndo: store.history.canUndo || documentCanUndo,
    canRedo: store.history.canRedo || documentCanRedo,
    onUndo: () => void undoEditorOp(),
    onRedo: () => void redoEditorOp(),
    onChangeFontSize: sel.changeFontSize,
    onChangeFill: sel.changeFill,
    onChangeOutline: sel.changeOutline,
    onChangeFontFamily: (family: string) => {
      void sel.changeFontFamily(family);
    },
    onToggleItalic: sel.toggleItalic,
    onDelete: sel.deleteSelection,
    onToggleLock,
    onChangeCase,
    onChangeZOrder,
    onAlign,
    onDistribute,
    onTransformImage,
    selectionAllLocked,
    hasRunSelection: selection.runIds.length > 0,
    hasImageSelection: selection.imageIds.length > 0,
    selectionCount: selection.runIds.length + selection.imageIds.length,
    canAlignLines,
    disabled:
      !state.hasDocument || (selection.runIds.length === 0 && selection.imageIds.length === 0),
  };
}
