// SPDX-License-Identifier: Apache-2.0
// The picture's own menu on a real document: Copy image (Select tool › image menu,
// convertActions.copyImage) puts the picture's pixels on the clipboard as PNG, and Edit
// picture in a new tab (ImageToolsHost, mode 'tab') hands the picture to a linked tab whose
// Save replaces it as one undo step.
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { unzlibSync } from 'fflate';
import { bytesWith, close, open, pixel } from '../engine/text/cov-obj-helpers';
import { makeFixture } from '../engine/helpers/fixtures';
import { initI18n } from '@/app/i18n.svelte';
import { fireEvent, waitFor } from '@testing-library/dom';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { command } from './helpers/commands';
import TextLayer from '@/app/components/stage/TextLayer.svelte';
import { viewStore } from '@/app/stores/viewStore';
import { annotationStore } from '@/app/stores/annotationStore';
import Dialogs from '@/app/components/dialogs/Dialogs.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import { convertActions } from '@/app/convert/convertActions';
import { linkHost } from '@/app/editor/link-host';
import { captureImageToolsSession } from '@/app/editor/image-tools-session';
import {
  attachToCurrentDocument,
  currentDocumentBytes,
  editorStore,
} from '@/app/editor/editorSession';
import { readPage, type EditSession } from '@/engine/text/session';
import type { EditorLink, OfficeFile } from '@gladoffice/platform';

const mounted: ReturnType<typeof mount>[] = [];
const sessions: EditSession[] = [];
beforeAll(() => initI18n());
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(async () => {
  cleanupSvelte();
  annotationStore.getState().setImageSelection(null);
  viewStore.getState().setTool('hand');
  for (const c of mounted.splice(0)) await unmount(c);
  for (const s of sessions.splice(0)) close(s);
  document.body.replaceChildren();
  uiStore.getState().closeDialog();
  documentStore.getState().close();
  delete linkHost.openLinked;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A page with one 2x1 picture (left red, right blue) at 100,100 sized 80x40. */
async function openPicture() {
  const bytes = await bytesWith(
    [
      {
        rgb: [255, 0, 0],
        px: [2, 1],
        pixels: [
          [255, 0, 0],
          [0, 0, 255],
        ],
        box: { x: 100, y: 100, width: 80, height: 40 },
      },
    ],
    await makeFixture('blank'),
  );
  await documentStore.getState().openBytes({ name: 'picture.pdf', bytes });
  await attachToCurrentDocument();
  readPage(editorStore, 0);
}

/** RGB rows of an 8-bit RGBA or RGB PNG written with filter 0 in one IDAT. */
function pngPixels(png: Uint8Array) {
  const view = new DataView(png.buffer, png.byteOffset);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  const channels = png[25] === 6 ? 4 : 3;
  let at = 8;
  const idat: Uint8Array[] = [];
  while (at < png.length) {
    const len = view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    if (type === 'IDAT') idat.push(png.subarray(at + 8, at + 8 + len));
    at += 12 + len;
  }
  const raw = unzlibSync(new Uint8Array(idat.flatMap((c) => [...c])));
  const out: number[][] = [];
  for (let y = 0; y < height; y++) {
    const row = raw.subarray(y * (width * channels + 1) + 1);
    for (let x = 0; x < width; x++) out.push([...row.subarray(x * channels, x * channels + 3)]);
  }
  return { width, height, pixels: out };
}

it('Copy image writes the picture as a PNG of its own pixels to the clipboard', async () => {
  await openPicture();
  let written: Record<string, Promise<Blob>> | null = null;
  vi.stubGlobal(
    'ClipboardItem',
    class {
      constructor(readonly items: Record<string, Promise<Blob>>) {
        written = items;
      }
    },
  );
  const write = vi.fn(async (items: { items: Record<string, Promise<Blob>> }[]) => {
    await items[0]!.items['image/png'];
  });
  vi.stubGlobal('navigator', { ...navigator, clipboard: { write } });
  const toast = vi.spyOn(uiStore.getState(), 'toast');

  expect(await convertActions.copyImage(0, 0)).toBe(true);
  expect(write).toHaveBeenCalledOnce();
  const blob = await written!['image/png']!;
  expect(blob.type).toBe('image/png');
  const png = new Uint8Array(await blob.arrayBuffer());
  expect([...png.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  expect(pngPixels(png)).toEqual({
    width: 2,
    height: 1,
    pixels: [
      [255, 0, 0],
      [0, 0, 255],
    ],
  });
  expect(toast).toHaveBeenCalledWith('success', expect.any(String));
  // copying changes nothing in the document
  expect(editorStore.history.size().undo).toBe(0);
});

it('Copy image in the picture menu of the Select tool copies the right-clicked picture', async () => {
  await openPicture();
  let written: Record<string, Promise<Blob>> | null = null;
  vi.stubGlobal(
    'ClipboardItem',
    class {
      constructor(readonly items: Record<string, Promise<Blob>>) {
        written = items;
      }
    },
  );
  const write = vi.fn(async (items: { items: Record<string, Promise<Blob>> }[]) => {
    await items[0]!.items['image/png'];
  });
  vi.stubGlobal('navigator', { ...navigator, clipboard: { write } });
  flushSync(() => viewStore.getState().setTool('select'));
  const layer = renderSvelte(TextLayer, { pageIndex: 0, zoom: 1 }).getByTestId('text-layer-0');
  const height = documentStore.getState().pages[0]!.height;
  // The picture spans x 100..180 and y 100..140 in page space; right-click its middle.
  flushSync(() => fireEvent.contextMenu(layer, { clientX: 140, clientY: height - 120 }));
  expect(annotationStore.getState().imageSelection).toMatchObject({ pageIndex: 0, objectIndex: 0 });
  flushSync(() => fireEvent.click(command('view-image-menu.copyImage')));
  await waitFor(() => expect(write).toHaveBeenCalledOnce());
  const png = new Uint8Array(await (await written!['image/png']!).arrayBuffer());
  expect(pngPixels(png).pixels).toEqual([
    [255, 0, 0],
    [0, 0, 255],
  ]);
  expect(editorStore.history.size().undo).toBe(0);
});

it('Copy image of a missing object reports an error instead of copying', async () => {
  await openPicture();
  vi.stubGlobal(
    'ClipboardItem',
    class {
      constructor(readonly items: Record<string, Promise<Blob>>) {}
    },
  );
  const write = vi.fn(async (items: { items: Record<string, Promise<Blob>> }[]) => {
    await items[0]!.items['image/png'];
  });
  vi.stubGlobal('navigator', { ...navigator, clipboard: { write } });
  const toast = vi.spyOn(uiStore.getState(), 'toast');
  expect(await convertActions.copyImage(0, 5)).toBe(false);
  expect(toast).toHaveBeenCalledWith('error', expect.any(String));
});

it('Edit picture in a new tab opens the picture in a linked tab whose Save replaces it in one undo step', async () => {
  await openPicture();
  const links: { file: OfficeFile; link: EditorLink }[] = [];
  linkHost.openLinked = (file, link) => void links.push({ file, link });
  // the browser's canvas: the picture's pixels in, a PNG out; the edited file decodes to green
  let drawn: Uint8ClampedArray | null = null;
  const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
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
  vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    putImageData: (data: { data: Uint8ClampedArray }) => void (drawn = data.data),
    drawImage() {},
    getImageData: () => ({ data: new Uint8ClampedArray([0, 255, 0, 255]) }),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA==');
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) =>
    done(new Blob([png], { type: 'image/png' })),
  );
  mounted.push(mount(Dialogs, { target: document.body }));
  flushSync();

  editorStore.selection.selectImage(editorStore.document!.page(0).images[0]!.id);
  const session = captureImageToolsSession(editorStore, { canEdit: () => true })!;
  uiStore.getState().openDialog('imageTools', { session, mode: 'tab' });
  flushSync();
  await vi.waitFor(() => expect(links).toHaveLength(1));
  await vi.waitFor(() => expect(uiStore.getState().dialog).toBeNull());
  // the tab got the picture's own pixels, as a PNG file
  expect([...drawn!]).toEqual([255, 0, 0, 255, 0, 0, 255, 255]);
  const { file, link } = links[0]!;
  expect(file.mimeType).toBe('image/png');
  expect(file.name).toMatch(/\.png$/);
  expect([...file.bytes]).toEqual([...png]);
  expect(editorStore.history.size().undo).toBe(0);

  // Save in the tab replaces the picture: one undo step, written to the file
  expect(await link.save(file)).toBe('saved');
  expect(editorStore.history.size().undo).toBe(1);
  const saved = await open((await currentDocumentBytes())!);
  sessions.push(saved);
  expect(pixel(saved, 120, 120)).toEqual([0, 255, 0]);
  expect(pixel(saved, 160, 120)).toEqual([0, 255, 0]);
  editorStore.undo();
  const restored = await open((await currentDocumentBytes())!);
  sessions.push(restored);
  expect(pixel(restored, 110, 120)).toEqual([255, 0, 0]);
  expect(pixel(restored, 170, 120)).toEqual([0, 0, 255]);
});

it('Edit picture in a new tab does nothing without a host for linked tabs', async () => {
  await openPicture();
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
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    putImageData() {},
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA==');
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) =>
    done(new Blob([new Uint8Array([1])], { type: 'image/png' })),
  );
  mounted.push(mount(Dialogs, { target: document.body }));
  flushSync();
  editorStore.selection.selectImage(editorStore.document!.page(0).images[0]!.id);
  const session = captureImageToolsSession(editorStore, { canEdit: () => true })!;
  uiStore.getState().openDialog('imageTools', { session, mode: 'tab' });
  flushSync();
  await vi.waitFor(() => expect(uiStore.getState().dialog).toBeNull());
  expect(editorStore.history.size().undo).toBe(0);
});
