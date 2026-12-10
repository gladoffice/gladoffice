// SPDX-License-Identifier: Apache-2.0
// The desktop's native page rendering (docs/spec/native-compute.md, PDF rendering): when it
// is used, the copy it draws from, and the WASM path on any failure.
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeFixture } from '../engine/helpers/fixtures';

/** What the fake app was asked; `fail` makes its renders throw. */
const app = {
  caps: {
    version: 1,
    onnx: null,
    sheets: false,
    libreoffice: null,
    pdfRender: { pdfium: '8179' },
  } as Record<string, unknown> | null,
  opened: [] as Uint8Array[],
  closed: [] as number[],
  renders: [] as Record<string, unknown>[],
  fail: false,
};

/** A frame as Rust's `encode_frame` writes it. */
function frame(meta: unknown, bytes: Uint8Array): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(meta));
  const out = new Uint8Array(4 + json.length + bytes.length);
  new DataView(out.buffer).setUint32(0, json.length, true);
  out.set(json, 4);
  out.set(bytes, 4 + json.length);
  return out;
}

vi.mock('@gladoffice/platform/native-compute', async (actual) => ({
  ...(await actual<typeof import('@gladoffice/platform/native-compute')>()),
  nativeCaps: async () => app.caps,
  invokeNative: async (command: string, bytes: Uint8Array, meta: Record<string, unknown>) => {
    if (command === 'native_pdf_open') {
      app.opened.push(bytes);
      return new TextEncoder().encode(JSON.stringify({ id: app.opened.length, pageCount: 2 }));
    }
    if (command === 'native_pdf_close') {
      app.closed.push(meta.id as number);
      return new Uint8Array(0);
    }
    app.renders.push(meta);
    if (app.fail) throw new Error('native failed');
    if (meta.png) return frame({ width: 3, height: 2, format: 'png' }, new Uint8Array([1, 2]));
    // one pixel of 7s marks a native page
    return frame({ width: 1, height: 1, format: 'rgba' }, new Uint8Array([7, 7, 7, 7]));
  },
}));

async function load() {
  const { documentStore } = await import('@/app/stores/documentStore');
  const mirror = await import('@/app/render/pageMirror');
  const { renderPage } = await import('@/engine/pdfium/render');
  return { documentStore, renderPage, ...mirror };
}

const isNative = (bmp: { data: Uint8ClampedArray }) =>
  bmp.data.length === 4 && bmp.data.every((v) => v === 7);

beforeEach(() => {
  vi.resetModules();
  Object.assign(app, { opened: [], closed: [], renders: [], fail: false });
  app.caps = { ...app.caps!, pdfRender: { pdfium: '8179' } };
  // the worker never starts: these tests are about the native path
  vi.stubGlobal('requestIdleCallback', () => 0);
  vi.stubGlobal('cancelIdleCallback', () => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('in the desktop app PDF pages are drawn natively from a copy of the stored bytes', async () => {
  const { documentStore, renderPageBitmap } = await load();
  await documentStore.getState().openBytes({ name: 'a.pdf', bytes: await makeFixture('text') });
  const { doc, file } = documentStore.getState();
  const drawn = await renderPageBitmap(doc!, 0, 0.5);
  expect(isNative(drawn)).toBe(true);
  expect(app.opened).toHaveLength(1);
  expect(Buffer.from(app.opened[0]!).equals(Buffer.from(file!.bytes))).toBe(true);
  expect(app.renders[0]).toMatchObject({ id: 1, page: 0, scale: 0.5 });
  documentStore.getState().close();
  await vi.waitFor(() => expect(app.closed).toEqual([1]));
});

it('without the native renderer in caps pages are drawn in WASM and nothing native is called', async () => {
  app.caps = { ...app.caps!, pdfRender: null };
  const { documentStore, renderPage, renderPageBitmap } = await load();
  await documentStore.getState().openBytes({ name: 'b.pdf', bytes: await makeFixture('text') });
  const doc = documentStore.getState().doc!;
  const drawn = await renderPageBitmap(doc, 0, 0.25);
  expect(drawn.width).toBe(renderPage(doc, 0, { scale: 0.25 }).width);
  expect(app.opened).toHaveLength(0);
  expect(app.renders).toHaveLength(0);
  documentStore.getState().close();
});

it('a page changed in place is drawn in WASM until the store installs the next document', async () => {
  const { documentStore, renderPageBitmap } = await load();
  await documentStore
    .getState()
    .openBytes({ name: 'c.pdf', bytes: await makeFixture('two-pages') });
  const doc = documentStore.getState().doc!;
  documentStore.getState().markPageChanged(0);
  expect(isNative(await renderPageBitmap(doc, 0, 0.25))).toBe(false);
  expect(isNative(await renderPageBitmap(doc, 1, 0.25))).toBe(true);

  await documentStore.getState().replaceBytes(await makeFixture('two-pages'));
  const next = documentStore.getState().doc!;
  expect(isNative(await renderPageBitmap(next, 0, 0.25))).toBe(true);
  expect(app.opened).toHaveLength(2);
  expect(app.closed).toEqual([1]);
  expect(app.renders.at(-1)).toMatchObject({ id: 2, page: 0 });
  documentStore.getState().close();
});

it('a native failure draws the page in WASM', async () => {
  const { documentStore, renderPage, renderPageBitmap } = await load();
  await documentStore.getState().openBytes({ name: 'd.pdf', bytes: await makeFixture('text') });
  const doc = documentStore.getState().doc!;
  app.fail = true;
  const drawn = await renderPageBitmap(doc, 0, 0.25);
  expect(app.renders).toHaveLength(1);
  expect(
    Buffer.from(drawn.data).equals(Buffer.from(renderPage(doc, 0, { scale: 0.25 }).data)),
  ).toBe(true);
  documentStore.getState().close();
});

it('OCR pages are drawn natively at the OCR scale, without annotations or forms, as PNG', async () => {
  const { documentStore, nativeCopyFor } = await load();
  const { nativeOcrRenderer } = await import('@/app/render/nativeOcr');
  const { ocrPageScale } = await import('@/engine/ocr/raster');
  await documentStore.getState().openBytes({ name: 'e.pdf', bytes: await makeFixture('text') });
  const doc = documentStore.getState().doc!;
  const copy = await nativeCopyFor(doc);
  expect(copy).not.toBeNull();
  const wasm = {
    render: vi.fn(async () => ({ png: new Uint8Array([9]), width: 1, height: 1 })),
    dispose: vi.fn(),
  };
  const renderer = nativeOcrRenderer(copy!, doc, wasm);
  const raster = await renderer.render(0, 300, 1);
  expect(raster).toEqual({ png: new Uint8Array([1, 2]), width: 3, height: 2 });
  expect(app.renders[0]).toMatchObject({
    page: 0,
    scale: ocrPageScale(doc, 0, 300),
    rotation: 1,
    annotations: false,
    forms: false,
    png: true,
  });
  expect(wasm.render).not.toHaveBeenCalled();
  app.fail = true;
  expect((await renderer.render(0, 300, 0)).png).toEqual(new Uint8Array([9]));
  renderer.dispose();
  expect(wasm.dispose).toHaveBeenCalled();

  // an in-place change: no native copy for OCR until the next installed document
  documentStore.getState().markPageChanged(0);
  expect(await nativeCopyFor(doc)).toBeNull();
  documentStore.getState().close();
});
