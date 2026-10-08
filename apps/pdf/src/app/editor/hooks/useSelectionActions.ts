// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
import { useCallback } from "react";
import { DeleteImageCommand } from "@/engine/text/commands/DeleteImageCommand";
import { ReplaceImageCommand } from "@/engine/text/commands/ReplaceImageCommand";
import type { DecodedImage } from "@/engine/text/pdfiumBitmapUtils";
import { DeleteObjectCommand } from "@/engine/text/commands/DeleteObjectCommand";
import { DuplicateRunCommand } from "@/engine/text/commands/DuplicateRunCommand";
import { SetColourCommand } from "@/engine/text/commands/SetColourCommand";
import { SetTextOutlineCommand } from "@/engine/text/commands/SetTextOutlineCommand";
import { SetFontFamilyCommand } from "@/engine/text/commands/SetFontFamilyCommand";
import { SetFontSizeCommand } from "@/engine/text/commands/SetFontSizeCommand";
import { parseCssColor } from "@/engine/text/model/Color";
import { ensureDeviceFontReady } from "@/engine/text/util/deviceFontEmbed";
import type { EditorStore } from "@/engine/text/store/EditorStore";
import { isItalicFamily } from "@/engine/text/util/fontFamily";
import { italicCapability } from "@/engine/text/util/fontCapability";
import { loadedLocalFonts } from "@/engine/text/util/localFonts";
import { CompositeCommand } from "@/engine/text/commands/CompositeCommand";
import type { Command } from "@/engine/text/commands/Command";
import { REGIONAL_FONTS } from '@/engine/fonts/fallback';
import { useUiStore } from '@/app/stores/uiStore';
import i18next from 'i18next';

/** The fields the selection actions read off a run they are about to change. */
interface SelectedRun {
  id: string;
  pageIndex: number;
  fontId: string;
  fill: { r: number; g: number; b: number; a: number };
}

/** Bundle of callbacks that operate on the current selection. */
export function useSelectionActions(store: EditorStore) {
  const forEachSelectedRun = useCallback(
    (visit: (run: SelectedRun) => void) => {
      const sel = store.selection.value;
      const doc = store.document;
      if (!doc || sel.runIds.length === 0) return;
      // Pre-index the selection for O(1) membership in the nested walk.
      const selIds = new Set(sel.runIds);
      for (const page of doc.loadedPages()) {
        for (const run of page.runs) {
          // Locked runs are selectable but must not mutate.
          if (selIds.has(run.id) && !run.locked) visit(run);
        }
      }
    },
    [store],
  );

  // One command per run, dispatched as ONE undo step - same reason
  // `deleteSelection` groups its deletes. Select-all now reaches the whole
  // document, so a per-run dispatch left the user hundreds of undos behind and
  // the first Ctrl+Z looked like the restyle had only covered part of the file.
  const dispatchPerRun = useCallback(
    (build: (run: SelectedRun) => Command | null) => {
      const cmds: Command[] = [];
      forEachSelectedRun((run) => {
        const cmd = build(run);
        if (cmd) cmds.push(cmd);
      });
      if (cmds.length === 1) store.dispatch(cmds[0]);
      else if (cmds.length > 1) store.dispatch(new CompositeCommand(cmds));
    },
    [store, forEachSelectedRun],
  );

  const changeFontSize = useCallback(
    (size: number) => {
      dispatchPerRun(
        (run) =>
          new SetFontSizeCommand({
            pageIndex: run.pageIndex,
            runId: run.id,
            nextSize: size,
          }),
      );
    },
    [dispatchPerRun],
  );

  const changeFill = useCallback(
    (hex: string) => {
      const fill = parseCssColor(hex);
      if (!fill) return;
      dispatchPerRun(
        (run) =>
          new SetColourCommand({
            pageIndex: run.pageIndex,
            runId: run.id,
            // The picker edits RGB only; keep each run's OWN alpha so
            // recolouring semi-transparent text doesn't force it opaque.
            nextFill: { ...fill, a: run.fill.a },
          }),
      );
    },
    [dispatchPerRun],
  );

  const changeOutline = useCallback(
    (hex: string | null, width: number) => {
      const stroke = hex ? parseCssColor(hex) : null;
      dispatchPerRun(
        (run) =>
          new SetTextOutlineCommand({
            pageIndex: run.pageIndex,
            runId: run.id,
            stroke: stroke ? { ...stroke, a: 255 } : null,
            width,
          }),
      );
    },
    [dispatchPerRun],
  );

  const changeFontFamily = useCallback(
    async (family: string) => {
      // Embedding is async and Command.apply is not, so warm the bytes first.
      // A no-op for the built-in families.
      const doc = store.document;
      const selection = store.selection.value;
      const bundled = Object.values(REGIONAL_FONTS).some((font) => font.family === family);
      const ui = useUiStore.getState();
      if (bundled) ui.setBusy('textFonts');
      let ready = false;
      try { ready = await ensureDeviceFontReady(family); }
      finally { if (bundled && useUiStore.getState().busy === 'textFonts') ui.setBusy(null); }
      if (store.document !== doc || store.selection.value !== selection) return;
      if (bundled && !ready) {
        ui.showError(i18next.t('dialogs.error.title'), i18next.t('dialogs.error.fontDownload'));
        return;
      }
      dispatchPerRun(
        (run) =>
          new SetFontFamilyCommand({
            pageIndex: run.pageIndex,
            runId: run.id,
            nextFamily: family,
          }),
      );
    },
    [dispatchPerRun, store],
  );

  const toggleItalic = useCallback(async () => {
    const fonts = loadedLocalFonts();
    const targets: Array<{
      pageIndex: number;
      runId: string;
      family: string;
      device: boolean;
    }> = [];
    forEachSelectedRun((run) => {
      const cap = italicCapability(
        run.fontId,
        !isItalicFamily(run.fontId),
        fonts,
      );
      // No real italic cut for this face. Leave it alone: swapping the
      // document's own font for Helvetica-Oblique is not making it italic.
      if (!cap.family) return;
      targets.push({
        pageIndex: run.pageIndex,
        runId: run.id,
        family: cap.family,
        device: cap.source === "device",
      });
    });
    // Embedding is async and Command.apply is not, so warm the bytes first.
    for (const target of targets) {
      if (target.device) await ensureDeviceFontReady(target.family);
    }
    const cmds = targets.map(
      (target) =>
        new SetFontFamilyCommand({
          pageIndex: target.pageIndex,
          runId: target.runId,
          nextFamily: target.family,
        }),
    );
    if (cmds.length === 1) store.dispatch(cmds[0]);
    else if (cmds.length > 1) store.dispatch(new CompositeCommand(cmds));
  }, [store, forEachSelectedRun]);

  const deleteSelection = useCallback(() => {
    const sel = store.selection.value;
    const doc = store.document;
    if (!doc) return;
    if (sel.runIds.length === 0 && sel.imageIds.length === 0) return;
    // Collect one command per object but dispatch them as ONE composite: a
    // 30-object delete must be a single undo step, not 30.
    const cmds: Array<DeleteObjectCommand | DeleteImageCommand> = [];
    for (const page of doc.loadedPages()) {
      for (const run of page.runs) {
        if (sel.runIds.includes(run.id) && !run.locked) {
          cmds.push(
            new DeleteObjectCommand({
              pageIndex: run.pageIndex,
              runId: run.id,
            }),
          );
        }
      }
      for (const img of page.images) {
        if (sel.imageIds.includes(img.id) && !img.locked) {
          cmds.push(
            new DeleteImageCommand({
              pageIndex: img.pageIndex,
              imageId: img.id,
            }),
          );
        }
      }
    }
    if (cmds.length === 1) store.dispatch(cmds[0]);
    else if (cmds.length > 1) store.dispatch(new CompositeCommand(cmds));
    store.selection.clear();
  }, [store]);

  const replaceImageById = useCallback(
    (
      pageIndex: number,
      imageId: string,
      image: DecodedImage,
      jpegBytes?: Uint8Array,
    ) => {
      const doc = store.document;
      if (!doc) return;
      // By id, not the live selection: an external edit can land long after
      // the user selected something else, or opened another document.
      const page = doc.loadedPages().find((p) => p.index === pageIndex);
      const img = page?.images.find((i) => i.id === imageId);
      if (!img || img.locked) return;
      store.dispatch(
        new ReplaceImageCommand({
          pageIndex: img.pageIndex,
          imageId: img.id,
          image,
          jpegBytes,
        }),
      );
    },
    [store],
  );

  const replaceSelectedImage = useCallback(
    (image: DecodedImage, jpegBytes?: Uint8Array) => {
      const sel = store.selection.value;
      if (sel.imageIds.length !== 1) return;
      const doc = store.document;
      const img = doc
        ?.loadedPages()
        .flatMap((p) => p.images)
        .find((i) => i.id === sel.imageIds[0]);
      if (!img) return;
      replaceImageById(img.pageIndex, img.id, image, jpegBytes);
    },
    [store, replaceImageById],
  );

  const duplicateFirstSelected = useCallback(() => {
    const sel = store.selection.value;
    if (sel.runIds.length === 0) return;
    const doc = store.document;
    if (!doc) return;
    const targetId = sel.runIds[0];
    for (const page of doc.loadedPages()) {
      for (const r of page.runs) {
        if (r.id !== targetId) continue;
        const cmd = new DuplicateRunCommand({
          pageIndex: r.pageIndex,
          runId: targetId,
        });
        store.dispatch(cmd);
        if (cmd.insertedRunId) store.selection.selectOne(cmd.insertedRunId);
        return;
      }
    }
  }, [store]);

  return {
    changeFontSize,
    changeFill,
    changeOutline,
    changeFontFamily,
    toggleItalic,
    deleteSelection,
    replaceSelectedImage,
    replaceImageById,
    duplicateFirstSelected,
  };
}
