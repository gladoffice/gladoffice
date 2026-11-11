// SPDX-License-Identifier: Apache-2.0
import { fireEvent, screen } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ImageHandle from '@/app/editor/components/ImageHandle.svelte';
import { DisplayTransform } from '@/engine/text/model/DisplayTransform';
import type { ImageObjectSnapshot } from '@/engine/text/types';
import '../engine/helpers/pdfium';
import { PDFDocument } from 'pdf-lib';
import EditOverlay from '@/app/editor/components/EditOverlay.svelte';
import {
  currentDocumentBytes,
  editorStore,
  enterEditMode,
  exitEditMode,
} from '@/app/editor/editorSession';
import { documentStore } from '@/app/stores/documentStore';

const image: ImageObjectSnapshot = {
  id: 'mobile-image',
  pageIndex: 0,
  bounds: { x: 45, y: 380, width: 90, height: 60 },
  matrix: { a: 90, b: 0, c: 0, d: 60, e: 45, f: 380 },
};
// jsdom has no layout or pointer capture; supply geometry for real pointer gestures.
const mounted: ReturnType<typeof mount>[] = [];
beforeEach(() => {
  vi.stubGlobal(
    'PointerEvent',
    class extends MouseEvent {
      readonly pointerId: number;
      constructor(type: string, options: PointerEventInit = {}) {
        super(type, options);
        this.pointerId = options.pointerId ?? 0;
      }
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.releasePointerCapture = vi.fn();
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
    const x = Number(match?.[1] || parseFloat(this.style.left) || 0),
      y = Number(match?.[2] || parseFloat(this.style.top) || 0);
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
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component);
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  exitEditMode();
  documentStore.getState().close();
  vi.restoreAllMocks();
});

function open(selected = false, transform = DisplayTransform.identity(400, 600), scale = 0.1) {
  const onSelect = vi.fn(),
    onTransformCommit = vi.fn();
  const target = document.body.appendChild(document.createElement('div'));
  target.style.cssText = `position:relative;width:${transform.displayWidth * scale}px;height:${transform.displayHeight * scale}px`;
  mounted.push(
    mount(ImageHandle, {
      target,
      props: {
        image,
        pageHeight: transform.displayHeight,
        transform,
        scale,
        selected,
        onSelect,
        onTransformCommit,
      },
    }),
  );
  flushSync();
  return {
    onSelect,
    onTransformCommit,
    handle: screen.getByTestId('pdf-editor-image-mobile-image'),
  };
}
function drag(handle: Element, dx = 0, dy = 0) {
  fireEvent.pointerDown(handle, { pointerId: 1, clientX: 8, clientY: 18 });
  if (dx || dy) fireEvent.pointerMove(handle, { pointerId: 1, clientX: 8 + dx, clientY: 18 + dy });
  fireEvent.pointerUp(handle, { pointerId: 1, clientX: 8 + dx, clientY: 18 + dy });
  fireEvent.click(handle);
}
it('PDF picture right-click waits for release before opening the menu', async () => {
  const { handle, onSelect } = open();
  flushSync(() => fireEvent.contextMenu(handle, { buttons: 2, clientX: 8, clientY: 18 }));
  expect(onSelect).toHaveBeenCalledOnce();
  expect(screen.queryByRole('menuitem')).toBeNull();
  fireEvent.pointerUp(window, { button: 2 });
  await vi.waitFor(() => expect(screen.getAllByRole('menuitem')[0]).toBeVisible());
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent?.trim())).toEqual([
    'Remove background',
    'Edit picture',
  ]);
});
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
  fireEvent.pointerDown(corner, { button: 0, clientX: 14, clientY: 24 });
  fireEvent.pointerMove(corner, { clientX: 16, clientY: 27 });
  fireEvent.pointerUp(corner, { clientX: 16, clientY: 27 });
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
  fireEvent.pointerDown(corner, { button: 0, clientX: 14, clientY: 24 });
  fireEvent.pointerMove(corner, { clientX: 16, clientY: 27 });
  fireEvent.pointerUp(corner, { clientX: 16, clientY: 27 });
  expect(onTransformCommit).toHaveBeenCalledTimes(1);
  onTransformCommit.mockClear();
  fireEvent.pointerDown(corner, { button: 0, clientX: 14, clientY: 24 });
  fireEvent.pointerUp(corner, { clientX: 14, clientY: 24 });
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
    fireEvent.pointerDown(corner, { button: 0, clientX: 14, clientY: 24 });
    fireEvent.pointerMove(corner, { clientX: 14, clientY: 24 });
    fireEvent.pointerUp(corner, { clientX: 14, clientY: 24 });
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
  await documentStore.getState().openBytes({ name: 'Image selection.pdf', bytes: original });
  await enterEditMode();
  const target = document.body.appendChild(document.createElement('div'));
  target.style.cssText = 'width:40px;height:60px';
  mounted.push(
    mount(EditOverlay, { target, props: { pageIndex: 0, cssScale: 0.1, paintedRevision: 0 } }),
  );
  flushSync();
  const handle = document.querySelector<HTMLElement>('[data-testid^="pdf-editor-image-"]')!;
  expect(handle.style.width).toBe('9px');
  expect(handle.style.height).toBe('8px');
  expect(documentStore.getState().dirty).toBe(false);
  expect(editorStore.history.size()).toEqual({ undo: 0, redo: 0 });
  drag(handle);
  expect(editorStore.selection.value.imageIds).toHaveLength(1);
  expect(documentStore.getState().dirty).toBe(false);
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
    fireEvent.pointerDown(corner, { button: 0, clientX: 14, clientY: 24 });
    fireEvent.pointerMove(corner, { clientX: 14 + dx, clientY: 24 + dy });
    fireEvent.pointerUp(corner, { clientX: 14 + dx, clientY: 24 + dy });
    expect(onTransformCommit).toHaveBeenCalledExactlyOnceWith({ x, y, width: 110, height: 90 });
  },
);

it('PDF image resize returning to its start does not create a history command', () => {
  const { handle, onTransformCommit } = open(true);
  const corner = handle.querySelector<HTMLElement>('[style*="se-resize"]')!;
  fireEvent.pointerDown(corner, { button: 0, clientX: 14, clientY: 24 });
  fireEvent.pointerMove(corner, { clientX: 16, clientY: 27 });
  fireEvent.pointerMove(corner, { clientX: 14, clientY: 24 });
  fireEvent.pointerUp(corner, { clientX: 14, clientY: 24 });
  expect(onTransformCommit).not.toHaveBeenCalled();
});

it('PDF image cancellation releases capture and restores the uncommitted preview', () => {
  const { handle, onTransformCommit } = open();
  for (const type of ['pointercancel', 'lostpointercapture']) {
    fireEvent.pointerDown(handle, { pointerId: 7, clientX: 8, clientY: 18 });
    fireEvent.pointerMove(handle, { pointerId: 7, clientX: 10, clientY: 21 });
    flushSync();
    expect(handle).toHaveStyle({ left: '6.5px', top: '19px' });
    expect(handle.setPointerCapture).toHaveBeenLastCalledWith(7);
    handle.dispatchEvent(new PointerEvent(type, { pointerId: 7, bubbles: true }));
    fireEvent.pointerUp(handle, { pointerId: 7, clientX: 10, clientY: 21 });
    flushSync();
    expect(handle).toHaveStyle({ left: '4.5px', top: '16px' });
    expect(handle.releasePointerCapture).toHaveBeenLastCalledWith(7);
    expect(onTransformCommit).not.toHaveBeenCalled();
  }
});
