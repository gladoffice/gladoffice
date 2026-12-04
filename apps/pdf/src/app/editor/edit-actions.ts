// SPDX-License-Identifier: Apache-2.0
import { editorStore, enterEditMode } from '@/app/editor/editorSession';
import { documentStore } from '@/app/stores/documentStore';
import { documentEditable } from '@/app/editor/open-image-tools';
import type { LibraryApply } from '@gladoffice/platform';
import { AlignParagraphLinesCommand } from '@/engine/text/commands/AlignParagraphLinesCommand';
import { MergeRunsCommand } from '@/engine/text/commands/MergeRunsCommand';
import { UngroupParagraphCommand } from '@/engine/text/commands/UngroupParagraphCommand';
import { InsertImageCommand } from '@/engine/text/commands/InsertImageCommand';
import { decodeImageForEmbed, pickImageFile } from '@/engine/text/util/imagePicking';
import type { DecodedImage } from '@/engine/text/pdfiumBitmapUtils';
import { DisplayTransform } from '@/engine/text/model/DisplayTransform';
import { viewStore } from '@/app/stores/viewStore';
import { exportSelectedImage } from '@/app/document/exportActions';

const INSERTED_IMAGE_RATIO = 0.4;

/** Editor actions that are not part of Stirling's toolbar controller. */
export function editActions() {
  const alignLines = (align: 'left' | 'center' | 'right') => {
    const doc = editorStore.document;
    if (!doc) return;
    const mode = align === 'center' ? 'center-h' : align;
    const ids = new Set(editorStore.selection.value.runIds);
    for (const page of doc.loadedPages()) {
      for (const run of page.runs) {
        if (ids.has(run.id)) {
          editorStore.dispatch(
            new AlignParagraphLinesCommand({ pageIndex: page.index, runId: run.id, mode }),
          );
        }
      }
    }
  };

  const mergeRuns = () => {
    const doc = editorStore.document;
    if (!doc) return;
    const ids = editorStore.selection.value.runIds;
    if (ids.length < 2) return;
    const pageIndex = doc.loadedPages().find((p) => p.runs.some((r) => r.id === ids[0]))?.index;
    if (pageIndex === undefined) return;
    editorStore.dispatch(new MergeRunsCommand({ pageIndex, runIds: ids }));
    editorStore.selection.clear();
  };

  const ungroupParagraph = () => {
    const doc = editorStore.document;
    if (!doc) return;
    const id = editorStore.selection.value.runIds[0];
    if (!id) return;
    const page = doc.loadedPages().find((p) => p.runs.some((r) => r.id === id));
    if (!page) return;
    editorStore.dispatch(new UngroupParagraphCommand({ pageIndex: page.index, runId: id }));
    editorStore.selection.clear();
  };

  /** Upload image: a picked file, placed as `insertImageFile` places it. */
  const insertImage = async () => {
    if (!editorStore.document) return;
    const file = await pickImageFile();
    if (file) await insertImageFile(file);
  };

  /**
   * An image file on the current page, centred, as one undoable command (Insert image; also a
   * library picture or an SVG asset, rasterised, from the shell's libraries:
   * docs/spec/pdf-image-tools.md, Insert image).
   */
  const insertImageFile = async (file: File) => {
    if (!editorStore.document) return;
    const { decoded, jpegBytes } = await decodeImageForEmbed(file);
    placeImage(decoded, jpegBytes);
  };

  /** The decoded image on the current page, centred, as one command: synchronous. */
  const placeImage = (decoded: DecodedImage, jpegBytes?: Uint8Array): boolean => {
    const pageIndex = viewStore.getState().currentPage;
    const snapshot = editorStore.getState().pages[pageIndex];
    if (!snapshot) return false;
    const w = snapshot.width * INSERTED_IMAGE_RATIO;
    const h = w * (decoded.height / decoded.width);
    // Centre in the visible page, then invert the CropBox/rotation transform
    // to raw PDF space (commands store raw coordinates).
    const ll = DisplayTransform.fromData(snapshot.display).invert(
      (snapshot.width - w) / 2,
      (snapshot.height - h) / 2,
    );
    const cmd = new InsertImageCommand({
      pageIndex,
      rgba: new Uint8ClampedArray(
        decoded.rgba.buffer,
        decoded.rgba.byteOffset,
        decoded.rgba.byteLength,
      ),
      pixelWidth: decoded.width,
      pixelHeight: decoded.height,
      x: ll.x,
      y: ll.y,
      width: w,
      height: h,
      jpegBytes,
    });
    editorStore.dispatch(cmd);
    if (cmd.insertedImageId) editorStore.selection.selectImage(cmd.insertedImageId);
    return true;
  };

  /**
   * A library picture or SVG asset for this PDF (pdf-image-tools.md, Insert image): all or
   * nothing. Once the document has loaded, the image is decoded (nothing changes when it
   * cannot be), then the edit session is entered (as the Edit tab does); the answer is the one
   * synchronous step, run by the shell while the file is writable, that checks the PDF open
   * NOW (edit preparation may have replaced the object: that is no protection change) is the
   * one the session edits and may be changed, and puts the image in as an upload. False
   * otherwise: the shell opens the item as a new file and says so.
   */
  const insertLibraryImage = async (file: File): Promise<LibraryApply | false> => {
    if (documentStore.getState().loading)
      await new Promise<void>((done) => {
        const stop = documentStore.subscribe((state) => {
          if (state.loading) return;
          stop();
          done();
        });
      });
    // a PDF whose permissions forbid changes takes nothing (as the image tools)
    if (!documentEditable()()) return false;
    // the picture first: an undecodable one leaves the ribbon, the tool and the PDF as they were
    let picked: Awaited<ReturnType<typeof decodeImageForEmbed>>;
    try {
      picked = await decodeImageForEmbed(file);
    } catch {
      return false;
    }
    // a tab made read-only meanwhile (its file taken by another window) is left as it is
    if (document.body.inert) return false;
    // always: an attached session left in the Hand tool (Escape) goes back to editing too;
    // a step that does not run or take the picture puts the tool and the tab back (`cancel`)
    const view = viewStore.getState();
    const before = { tool: view.tool, tab: view.tab };
    await enterEditMode();
    const cancel = () => {
      const now = viewStore.getState();
      now.setTool(before.tool);
      now.setTab(before.tab);
    };
    // one synchronous step: the PDF open now, edited by the session, still changeable
    const step = () => {
      const doc = documentStore.getState().doc;
      if (!doc || editorStore.document?.hostDocument !== doc || !documentEditable()()) return false;
      return placeImage(picked.decoded, picked.jpegBytes);
    };
    return Object.assign(step, { cancel });
  };

  const extractSelectedImage = async () => {
    await exportSelectedImage();
  };

  const replaceSelectedImage = async (
    replace: (image: DecodedImage, jpegBytes?: Uint8Array) => void,
  ) => {
    const file = await pickImageFile();
    if (!file) return;
    const { decoded, jpegBytes } = await decodeImageForEmbed(file);
    replace(decoded, jpegBytes);
  };

  return {
    alignLines,
    mergeRuns,
    ungroupParagraph,
    insertImage,
    insertImageFile,
    insertLibraryImage,
    extractSelectedImage,
    replaceSelectedImage,
  };
}
