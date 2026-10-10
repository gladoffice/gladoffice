// SPDX-License-Identifier: Apache-2.0
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ImageHandle } from '@/app/editor/components/ImageHandle';
import { DisplayTransform } from '@/engine/text/model/DisplayTransform';
import type { ImageObjectSnapshot } from '@/engine/text/types';
import '../engine/helpers/pdfium';
import { PDFDocument } from 'pdf-lib';
import { EditOverlay } from '@/app/editor/components/EditOverlay';
import {
  currentDocumentBytes,
  editorStore,
  enterEditMode,
  exitEditMode,
} from '@/app/editor/editorSession';
import { useDocumentStore } from '@/app/stores/documentStore';

const image: ImageObjectSnapshot = {
  id: 'mobile-image',
  pageIndex: 0,
  bounds: { x: 45, y: 380, width: 90, height: 60 },
  matrix: { a: 90, b: 0, c: 0, d: 60, e: 45, f: 380 },
};
// jsdom has no layout. Resolve only the pixel dimensions/translation used by Rnd,
// so its real mouse gesture implementation sees the same 9x8 hitbox as the browser.
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return Math.round(parseFloat(this.style.width) || 0);
  });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return Math.round(parseFloat(this.style.height) || 0);
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const match = /translate\(([-.\d]+)px,\s*([-.\d]+)px\)/.exec(this.style.transform);
    const x = Number(match?.[1] || 0),
      y = Number(match?.[2] || 0);
    const width = parseFloat(this.style.width) || 0,
      height = parseFloat(this.style.height) || 0;
    return {
      x,
      y,
      left: x,
      top: y,
      width,
      height,
      right: x + width,
      bottom: y + height,
      toJSON() {},
    };
  });
});
afterEach(() => {
  cleanup();
  exitEditMode();
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
});

function open(selected = false, transform = DisplayTransform.identity(400, 600), scale = 0.1) {
  const onSelect = vi.fn(),
    onTransformCommit = vi.fn();
  render(
    <div
      style={{
        position: 'relative',
        width: transform.displayWidth * scale,
        height: transform.displayHeight * scale,
      }}
    >
      <ImageHandle
        image={image}
        pageHeight={transform.displayHeight}
        transform={transform}
        scale={scale}
        selected={selected}
        onSelect={onSelect}
        onTransformCommit={onTransformCommit}
      />
    </div>,
  );
  return {
    onSelect,
    onTransformCommit,
    handle: screen.getByTestId('pdf-editor-image-mobile-image'),
  };
}
function drag(handle: Element, dx = 0, dy = 0) {
  fireEvent.pointerDown(handle, { pointerId: 1, clientX: 8, clientY: 18 });
  fireEvent.mouseDown(handle, { button: 0, clientX: 8, clientY: 18 });
  if (dx || dy) fireEvent.mouseMove(document, { clientX: 8 + dx, clientY: 18 + dy });
  fireEvent.mouseUp(document, { clientX: 8 + dx, clientY: 18 + dy });
  fireEvent.click(handle);
}
it('PDF image selection at 10% zoom does not commit minimum hit-area padding', () => {
  const { handle, onSelect, onTransformCommit } = open();
  expect(handle.style.width).toBe('9px');
  expect(handle.style.height).toBe('8px');
  drag(handle);
  expect(onSelect).toHaveBeenCalled();
  expect(onTransformCommit).not.toHaveBeenCalled();
});
it('PDF image dragging preserves original dimensions below the minimum hit area', () => {
  const { handle, onTransformCommit } = open();
  drag(handle, 2, 3);
  expect(onTransformCommit).toHaveBeenCalledExactlyOnceWith({
    x: 65,
    y: 350,
    width: 90,
    height: 60,
  });
});
it('PDF image resizing applies gesture deltas without committing hit-area padding', () => {
  const { handle, onTransformCommit } = open(true);
  const corner = handle.querySelector<HTMLElement>('[style*="se-resize"]')!;
  expect(corner).not.toBeNull();
  fireEvent.mouseDown(corner, { button: 0, clientX: 14, clientY: 24 });
  fireEvent.mouseMove(window, { clientX: 16, clientY: 27 });
  fireEvent.mouseUp(window, { clientX: 16, clientY: 27 });
  expect(onTransformCommit).toHaveBeenCalledExactlyOnceWith({
    x: 45,
    y: 350,
    width: 110,
    height: 90,
  });
});

it('PDF image no-move resizing stays inert after an earlier resize', () => {
  const { handle, onTransformCommit } = open(true);
  const corner = handle.querySelector<HTMLElement>('[style*="se-resize"]')!;
  fireEvent.mouseDown(corner, { button: 0, clientX: 14, clientY: 24 });
  fireEvent.mouseMove(window, { clientX: 16, clientY: 27 });
  fireEvent.mouseUp(window, { clientX: 16, clientY: 27 });
  expect(onTransformCommit).toHaveBeenCalledTimes(1);
  onTransformCommit.mockClear();
  fireEvent.mouseDown(corner, { button: 0, clientX: 14, clientY: 24 });
  fireEvent.mouseUp(window, { clientX: 14, clientY: 24 });
  expect(onTransformCommit).not.toHaveBeenCalled();
});
it.each([0, 1, 2, 3])(
  'PDF image selection and translation preserve cropped page rotation %s',
  (rotate) => {
    const transform = DisplayTransform.fromCropAndRotate(
      20,
      30,
      380,
      570,
      rotate,
      rotate % 2 ? 570 : 380,
      rotate % 2 ? 380 : 570,
    );
    const { handle, onTransformCommit } = open(false, transform);
    drag(handle);
    expect(onTransformCommit).not.toHaveBeenCalled();
    drag(handle, 1, 1);
    const delta = transform.invertVector(10, -10);
    expect(onTransformCommit).toHaveBeenCalledExactlyOnceWith({
      ...image.bounds,
      x: image.bounds.x + delta.x,
      y: image.bounds.y + delta.y,
    });
  },
);

it.each([0.1, 0.137, 1])(
  'PDF image click and no-move resize at scale %s remain selection-only',
  (scale) => {
    const { handle, onSelect, onTransformCommit } = open(
      true,
      DisplayTransform.identity(400, 600),
      scale,
    );
    drag(handle);
    const corner = handle.querySelector<HTMLElement>('[style*="se-resize"]')!;
    fireEvent.mouseDown(corner, { button: 0, clientX: 14, clientY: 24 });
    fireEvent.mouseMove(window, { clientX: 14, clientY: 24 });
    fireEvent.mouseUp(window, { clientX: 14, clientY: 24 });
    expect(onSelect).toHaveBeenCalled();
    expect(onTransformCommit).not.toHaveBeenCalled();
  },
);

it('PDF image selection at 10% zoom leaves source bytes and history unchanged', async () => {
  const pdf = await PDFDocument.create();
  const png = await pdf.embedPng(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  );
  pdf.addPage([400, 600]).drawImage(png, image.bounds);
  const original = await pdf.save();
  await act(async () => {
    await useDocumentStore.getState().openBytes({ name: 'Image selection.pdf', bytes: original });
    await enterEditMode();
  });
  render(
    <div style={{ width: 40, height: 60 }}>
      <EditOverlay pageIndex={0} cssScale={0.1} paintedRevision={0} />
    </div>,
  );
  const handle = document.querySelector<HTMLElement>('[data-testid^="pdf-editor-image-"]')!;
  expect(handle.style.width).toBe('9px');
  expect(handle.style.height).toBe('8px');
  expect(useDocumentStore.getState().dirty).toBe(false);
  expect(editorStore.history.size()).toEqual({ undo: 0, redo: 0 });
  drag(handle);
  expect(editorStore.selection.value.imageIds).toHaveLength(1);
  expect(useDocumentStore.getState().dirty).toBe(false);
  expect(editorStore.history.size()).toEqual({ undo: 0, redo: 0 });
  expect(await currentDocumentBytes()).toEqual(original);
});

it.each([
  ['nw-resize', -2, -3, 25, 380],
  ['ne-resize', 2, -3, 45, 380],
  ['sw-resize', -2, 3, 25, 350],
] as const)(
  'PDF image %s resize keeps its opposite unpadded corner fixed',
  (cursor, dx, dy, x, y) => {
    const { handle, onTransformCommit } = open(true);
    const corner = handle.querySelector<HTMLElement>(`[style*="${cursor}"]`)!;
    fireEvent.mouseDown(corner, { button: 0, clientX: 14, clientY: 24 });
    fireEvent.mouseMove(window, { clientX: 14 + dx, clientY: 24 + dy });
    fireEvent.mouseUp(window, { clientX: 14 + dx, clientY: 24 + dy });
    expect(onTransformCommit).toHaveBeenCalledExactlyOnceWith({ x, y, width: 110, height: 90 });
  },
);

it('PDF image resize returning to its start does not create a history command', () => {
  const { handle, onTransformCommit } = open(true);
  const corner = handle.querySelector<HTMLElement>('[style*="se-resize"]')!;
  fireEvent.mouseDown(corner, { button: 0, clientX: 14, clientY: 24 });
  fireEvent.mouseMove(window, { clientX: 16, clientY: 27 });
  fireEvent.mouseMove(window, { clientX: 14, clientY: 24 });
  fireEvent.mouseUp(window, { clientX: 14, clientY: 24 });
  expect(onTransformCommit).not.toHaveBeenCalled();
});
