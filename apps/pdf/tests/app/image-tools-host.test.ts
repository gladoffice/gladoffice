// SPDX-License-Identifier: Apache-2.0
import { fireEvent, screen } from '@testing-library/dom';
import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import type QuickSignDialog from '@/app/components/dialogs/QuickSignDialog.svelte';
import type ImageTools from '@/web-svelte/ImageTools.svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Dialogs from '@/app/components/dialogs/Dialogs.svelte';
import { uiStore } from '@/app/stores/uiStore';
import { initI18n } from '@/app/i18n';
import Toasts from '@/app/components/Toasts.svelte';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { openForEditing, readPage, type EditSession } from '@/engine/text/session';
import { InsertImageCommand } from '@/engine/text/commands/InsertImageCommand';
import { captureImageToolsSession } from '@/app/editor/image-tools-session';
import { readImageObjectPixels } from '@/engine/text/util/imagePixels';
const pictureEditor = vi.hoisted(() => ({ openPictureEditor: vi.fn() }));
vi.mock('@gladoffice/picture-editor', () => pictureEditor);
const mounted: ReturnType<typeof mount>[] = [];
const captured = vi.hoisted(() => ({
  target: undefined as unknown,
  props: undefined as ComponentProps<typeof ImageTools> | undefined,
}));
vi.mock('@/app/components/dialogs/QuickSignDialog.svelte', async (importOriginal) => {
  const original = await importOriginal<{ default: typeof QuickSignDialog }>();
  return {
    default: (...args: Parameters<typeof QuickSignDialog>) => {
      captured.target = args[1].target;
      return original.default(...args);
    },
  };
});
vi.mock('@/web-svelte/ImageTools.svelte', async (importOriginal) => {
  const original = await importOriginal<{ default: typeof ImageTools }>();
  return {
    default: (...args: Parameters<typeof ImageTools>) => {
      captured.props = args[1];
      return original.default(...args);
    },
  };
});
function setup() {
  mounted.push(mount(Dialogs, { target: document.body }));
  flushSync();
}
beforeEach(async () => {
  await initI18n();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    clearRect() {},
  } as unknown as CanvasRenderingContext2D);
  captured.target = undefined;
  captured.props = undefined;
});
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component);
  document.body.replaceChildren();
  vi.restoreAllMocks();
  uiStore.getState().closeDialog();
});
it('PDF signature dialogs retain the captured field target', () => {
  const target = { document: {}, field: { pageIndex: 0, index: 1 } };
  uiStore.getState().openDialog('quickSign', { target });
  setup();
  expect(screen.getByTestId('quicksign-dialog')).toBeInTheDocument();
  expect(captured.target).toBe(target);
});
it('PDF image dialogs bind the exact captured session and localized mode', () => {
  const session = {
    isCurrent: () => true,
    load: async () => null,
    preview: () => null,
    apply: () => false,
    dispose: vi.fn(),
  };
  uiStore.getState().openDialog('imageTools', { session, mode: 'crop' });
  setup();
  expect(screen.getByText('Crop image')).toBeInTheDocument();
  expect(captured.props!.session).toBe(session);
  flushSync(() => fireEvent.click(screen.getByRole('button', { name: 'Cancel' })));
  expect(uiStore.getState().dialog).toBeNull();
});
it('PDF reports an unreadable picture and tells the user to select it again', async () => {
  uiStore.setState({ toasts: [] });
  const apply = vi.fn();
  const session = {
    isCurrent: () => true,
    load: async () => null,
    preview: () => null,
    apply,
    dispose() {},
  };
  uiStore.getState().openDialog('imageTools', { session, mode: 'cutout' });
  setup();
  mounted.push(mount(Toasts, { target: document.body }));
  await vi.waitFor(() =>
    expect(
      screen.getByRole('button', {
        name: 'The image can no longer be edited. Select it again and retry.',
      }),
    ).toBeVisible(),
  );
  expect(apply).not.toHaveBeenCalled();
});

it('PDF picture right-click edits the picture and undo restores it', async () => {
  const view: EditSession = await openForEditing(await makeFixture('blank'));
  try {
    readPage(view.store, 0);
    const original = new Uint8ClampedArray(16).fill(255);
    const insert = new InsertImageCommand({
      pageIndex: 0,
      rgba: original,
      pixelWidth: 2,
      pixelHeight: 2,
      x: 100,
      y: 100,
      width: 40,
      height: 40,
    });
    view.store.dispatch(insert);
    view.store.selection.selectImage(insert.insertedImageId!);
    const image = () => view.doc.page(0).images[0]!;
    const pixels = () =>
      readImageObjectPixels(view.doc, 0, image().pdfiumObjPtr, { pixelSpace: 'source' })!.rgba;
    const before = [...pixels()];
    const edited = new Uint8ClampedArray([
      0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255,
    ]);
    // the picture editor's PNG, decoded through a canvas
    vi.stubGlobal(
      'ImageData',
      class {
        constructor(
          readonly data: Uint8ClampedArray,
          readonly width: number,
          readonly height: number,
        ) {}
      },
    );
    vi.stubGlobal('createImageBitmap', async () => ({ width: 2, height: 2, close() {} }));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      putImageData() {},
      drawImage() {},
      getImageData: () => ({ data: edited }),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,AA==',
    );
    setup();
    const open = () => {
      const session = captureImageToolsSession(view.store, { canEdit: () => true })!;
      uiStore.getState().openDialog('imageTools', { session, mode: 'edit' });
      flushSync();
    };
    // Cancel changes nothing
    pictureEditor.openPictureEditor.mockResolvedValueOnce(null);
    open();
    await vi.waitFor(() => expect(uiStore.getState().dialog).toBeNull());
    expect([...pixels()]).toEqual(before);
    // Apply replaces the picture in one undo step
    pictureEditor.openPictureEditor.mockResolvedValueOnce({
      blob: new Blob([new Uint8Array([1])], { type: 'image/png' }),
      width: 2,
      height: 2,
    });
    const undoBefore = view.store.history.size().undo;
    open();
    await vi.waitFor(() => expect(uiStore.getState().dialog).toBeNull());
    expect(pictureEditor.openPictureEditor).toHaveBeenLastCalledWith(
      expect.objectContaining({ src: 'data:image/png;base64,AA==' }),
    );
    expect([...pixels()]).toEqual([...edited]);
    expect(view.store.history.size().undo).toBe(undoBefore + 1);
    view.store.undo();
    expect([...pixels()]).toEqual(before);
  } finally {
    view.store.clearDocument();
    view.pdf.dispose();
  }
});
