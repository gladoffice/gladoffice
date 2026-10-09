import { useCallback } from 'react';
import { editorStore } from '@/app/editor/editorSession';
import { AlignParagraphLinesCommand } from '@/engine/text/commands/AlignParagraphLinesCommand';
import { MergeRunsCommand } from '@/engine/text/commands/MergeRunsCommand';
import { UngroupParagraphCommand } from '@/engine/text/commands/UngroupParagraphCommand';
import { InsertImageCommand } from '@/engine/text/commands/InsertImageCommand';
import { decodeImageForEmbed, pickImageFile } from '@/engine/text/util/imagePicking';
import { readImageObjectPixels } from '@/engine/text/util/imagePixels';
import type { DecodedImage } from '@/engine/text/pdfiumBitmapUtils';
import { encodeRgbaAsPng } from '@/engine/text/util/externalImageEdit';
import { DisplayTransform } from '@/engine/text/model/DisplayTransform';
import { useViewStore } from '@/app/stores/viewStore';
import { getPlatform, IMAGE_FILTER } from '@/platform';

const INSERTED_IMAGE_RATIO = 0.4;

/** Editor actions that are not part of Stirling's toolbar controller. */
export function useEditActions() {
  const alignLines = useCallback((align: 'left' | 'center' | 'right') => {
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
  }, []);

  const mergeRuns = useCallback(() => {
    const doc = editorStore.document;
    if (!doc) return;
    const ids = editorStore.selection.value.runIds;
    if (ids.length < 2) return;
    const pageIndex = doc.loadedPages().find((p) => p.runs.some((r) => r.id === ids[0]))?.index;
    if (pageIndex === undefined) return;
    editorStore.dispatch(new MergeRunsCommand({ pageIndex, runIds: ids }));
    editorStore.selection.clear();
  }, []);

  const ungroupParagraph = useCallback(() => {
    const doc = editorStore.document;
    if (!doc) return;
    const id = editorStore.selection.value.runIds[0];
    if (!id) return;
    const page = doc.loadedPages().find((p) => p.runs.some((r) => r.id === id));
    if (!page) return;
    editorStore.dispatch(new UngroupParagraphCommand({ pageIndex: page.index, runId: id }));
    editorStore.selection.clear();
  }, []);

  const insertImage = useCallback(async () => {
    const doc = editorStore.document;
    if (!doc) return;
    const file = await pickImageFile();
    if (!file) return;
    const { decoded, jpegBytes } = await decodeImageForEmbed(file);
    const pageIndex = useViewStore.getState().currentPage;
    const snapshot = editorStore.getState().pages[pageIndex];
    if (!snapshot) return;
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
  }, []);

  const extractSelectedImage = useCallback(async () => {
    const doc = editorStore.document;
    if (!doc) return;
    const id = editorStore.selection.value.imageIds[0];
    if (!id) return;
    for (const page of doc.loadedPages()) {
      const image = page.findImage(id);
      if (!image) continue;
      const pixels = readImageObjectPixels(doc, page.index, image.pdfiumObjPtr);
      if (!pixels) return;
      const png = await encodeRgbaAsPng(pixels);
      await getPlatform().saveAs(`image-p${page.index + 1}.png`, png, [IMAGE_FILTER]);
      return;
    }
  }, []);

  const replaceSelectedImage = useCallback(
    async (replace: (image: DecodedImage, jpegBytes?: Uint8Array) => void) => {
      const file = await pickImageFile();
      if (!file) return;
      const { decoded, jpegBytes } = await decodeImageForEmbed(file);
      replace(decoded, jpegBytes);
    },
    [],
  );

  return {
    alignLines,
    mergeRuns,
    ungroupParagraph,
    insertImage,
    extractSelectedImage,
    replaceSelectedImage,
  };
}
