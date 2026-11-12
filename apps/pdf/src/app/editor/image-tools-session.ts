// SPDX-License-Identifier: Apache-2.0
import type { EditorStore } from '@/engine/text/store/EditorStore';
import type { EditorDocument } from '@/engine/text/model/EditorDocument';
import { readImageObjectPixels, type ImagePixels } from '@/engine/text/util/imagePixels';
import { ReplaceImageCommand } from '@/engine/text/commands/ReplaceImageCommand';
import {
  cropImageMatrix,
  cropImagePixels,
  cutoutImagePixels,
  opacityImagePixels,
  type PixelCrop,
} from './image-tools-pixels';

export type ImageToolEdit =
  | { kind: 'crop'; rect: PixelCrop }
  | { kind: 'cutout' | 'opacity'; value: number }
  | { kind: 'replace'; pixels: ImagePixels };

export interface ImageToolsSession {
  /** the picture it edits, for a linked tab (docs/spec/picture-editor.md, Linked tab) */
  readonly target: { pageIndex: number; imageId: string };
  isCurrent(): boolean;
  load(): Promise<ImagePixels | null>;
  preview(edit: ImageToolEdit): ImagePixels | null;
  apply(edit: ImageToolEdit): boolean;
  dispose(): void;
}

interface ImageToolsOptions {
  canEdit(): boolean;
  readPixels?: (
    doc: EditorDocument,
    pageIndex: number,
    pointer: number,
  ) => ImagePixels | null | Promise<ImagePixels | null>;
}

/** Capture one editor target before any decoding; the existing store owns every mutation. */
export function captureImageToolsSession(
  store: EditorStore,
  options: ImageToolsOptions,
): ImageToolsSession | null {
  const document = store.document;
  const selected = store.selection.value;
  if (
    !document ||
    document.disposed ||
    !options.canEdit() ||
    selected.runIds.length ||
    selected.imageIds.length !== 1
  )
    return null;
  const image = document
    .loadedPages()
    .flatMap((page) => page.images)
    .find((item) => item.id === selected.imageIds[0]);
  if (!image || image.locked || !image.pdfiumObjPtr) return null;
  const pointer = image.pdfiumObjPtr;
  const matrix = { ...image.matrix };
  let active = true;
  let source: ImagePixels | null = null;
  let pending: Promise<ImagePixels | null> | null = null;
  let unsubscribeSelection = () => {};
  let unsubscribeDocument = () => {};

  function dispose() {
    if (!active) return;
    active = false;
    source = null;
    unsubscribeSelection();
    unsubscribeDocument();
  }

  function isCurrent(): boolean {
    const selection = store.selection.value;
    const valid =
      active &&
      store.document === document &&
      !document!.disposed &&
      options.canEdit() &&
      selection.runIds.length === 0 &&
      selection.imageIds.length === 1 &&
      selection.imageIds[0] === image!.id &&
      document!.page(image!.pageIndex).findImage(image!.id) === image &&
      !image!.locked &&
      image!.pdfiumObjPtr === pointer &&
      (Object.keys(matrix) as (keyof typeof matrix)[]).every(
        (key) => matrix[key] === image!.matrix[key],
      );
    if (!valid) dispose();
    return valid;
  }

  unsubscribeSelection = store.selection.subscribe(() => {
    isCurrent();
  });
  unsubscribeDocument = store.subscribe(() => {
    isCurrent();
  });

  function preview(edit: ImageToolEdit): ImagePixels | null {
    if (!source || !isCurrent()) return null;
    switch (edit.kind) {
      case 'replace':
        return edit.pixels;
      case 'crop':
        return cropImagePixels(source, edit.rect);
      case 'cutout':
        return cutoutImagePixels(source, edit.value);
      case 'opacity':
        return opacityImagePixels(source, edit.value);
    }
  }

  return {
    target: { pageIndex: image.pageIndex, imageId: image.id },
    isCurrent,
    dispose,
    load() {
      if (!isCurrent()) return Promise.resolve(null);
      if (pending) return pending;
      try {
        const read =
          options.readPixels ??
          ((doc: EditorDocument, pageIndex: number, object: number) =>
            readImageObjectPixels(doc, pageIndex, object, { pixelSpace: 'source' }));
        pending = Promise.resolve(read(document, image.pageIndex, pointer)).then(
          (pixels) => {
            if (!pixels || !isCurrent()) {
              dispose();
              return null;
            }
            source = { ...pixels, rgba: pixels.rgba.slice() };
            return { ...source, rgba: source.rgba.slice() };
          },
          () => {
            dispose();
            return null;
          },
        );
      } catch {
        dispose();
        pending = Promise.resolve(null);
      }
      return pending;
    },
    preview,
    apply(edit) {
      const pixels = preview(edit);
      if (!pixels || !source || !isCurrent()) return false;
      const nextMatrix =
        edit.kind === 'crop' ? cropImageMatrix(matrix, source, edit.rect) : undefined;
      const unchanged =
        pixels.width === source.width &&
        pixels.height === source.height &&
        pixels.rgba.every((value, index) => value === source!.rgba[index]);
      if (unchanged) {
        dispose();
        return true;
      }
      const command = new ReplaceImageCommand({
        pageIndex: image.pageIndex,
        imageId: image.id,
        image: pixels,
        matrix: nextMatrix,
        requireSuccess: true,
      });
      dispose();
      try {
        store.dispatch(command);
        return image.pdfiumObjPtr !== pointer;
      } catch {
        return false;
      }
    },
  };
}
