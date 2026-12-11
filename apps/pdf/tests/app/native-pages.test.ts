// SPDX-License-Identifier: Apache-2.0
// The desktop's native PDF rendering (docs/spec/native-compute.md, PDF rendering): OCR's
// pages only; the editor's pages and thumbnails stay on the WASM path.
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeFixture } from '../engine/helpers/fixtures';

/** What the fake app was asked; `fail` makes its renders throw. */
const app = {
  pdfRender: { pdfium: '8179' } as { pdfium: string } | null,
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
  nativeCaps: async () => ({
    version: 1,
    onnx: null,
    sheets: false,
    libreoffice: null,
    pdfRender: app.pdfRender,
  }),
  invokeNative: async (command: string, bytes: Uint8Array, meta: Record<string, unknown>) => {
    if (command === 'native_pdf_open') {
      app.opened.push(bytes);
      return new TextEncoder().encode(JSON.stringify({ id: app.opened.length, pageCount: 1 }));
    }
    if (command === 'native_pdf_close') {
      app.closed.push(meta.id as number);
      return new Uint8Array(0);
    }
    app.renders.push(meta);
    if (app.fail) throw new Error('native failed');
    return frame({ width: 3, height: 2, format: 'png' }, new Uint8Array([1, 2]));
  },
}));

const wasmRaster = { png: new Uint8Array([9]), width: 1, height: 1 };
const fakeWasm = () => ({ render: vi.fn(async () => wasmRaster), dispose: vi.fn() });

async function load() {
  const { documentStore } = await import('@/app/stores/documentStore');
  const mirror = await import('@/app/render/pageMirror');
  const { nativeOcrRenderer } = await import('@/app/render/nativeOcr');
  const { ocrPageScale } = await import('@/engine/ocr/raster');
  return { documentStore, nativeOcrRenderer, ocrPageScale, ...mirror };
}

beforeEach(() => {
  vi.resetModules();
  Object.assign(app, { pdfRender: { pdfium: '8179' }, opened: [], closed: [], renders: [] });
  app.fail = false;
  vi.stubGlobal('requestIdleCallback', () => 0);
  vi.stubGlobal('cancelIdleCallback', () => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('the editor draws its pages in WASM even where the native renderer is offered', async () => {
  const { documentStore, renderPageBitmap } = await load();
  const { renderPage } = await import('@/engine/pdfium/render');
  await documentStore.getState().openBytes({ name: 'a.pdf', bytes: await makeFixture('text') });
  const doc = documentStore.getState().doc!;
  const drawn = await renderPageBitmap(doc, 0, 0.25);
  expect(drawn.width).toBe(renderPage(doc, 0, { scale: 0.25 }).width);
  expect(app.opened).toHaveLength(0);
  expect(app.renders).toHaveLength(0);
  documentStore.getState().close();
});

it('OCR pages are drawn natively from the stored bytes at the OCR scale, without annotations or forms, as PNG', async () => {
  const { documentStore, nativeOcrRenderer, ocrPageScale, storedBytesCurrent } = await load();
  await documentStore.getState().openBytes({ name: 'b.pdf', bytes: await makeFixture('text') });
  const { doc, file } = documentStore.getState();
  expect(storedBytesCurrent(doc!)).toBe(true);
  const wasm = fakeWasm();
  const renderer = await nativeOcrRenderer(file!.bytes, undefined, doc!, wasm);
  expect(Buffer.from(app.opened[0]!).equals(Buffer.from(file!.bytes))).toBe(true);
  expect(await renderer.render(0, 300, 1)).toEqual({
    png: new Uint8Array([1, 2]),
    width: 3,
    height: 2,
  });
  expect(app.renders[0]).toEqual({
    id: 1,
    page: 0,
    scale: ocrPageScale(doc!, 0, 300),
    rotation: 1,
    annotations: false,
    forms: false,
    png: true,
  });
  expect(wasm.render).not.toHaveBeenCalled();
  renderer.dispose();
  expect(wasm.dispose).toHaveBeenCalled();
  await vi.waitFor(() => expect(app.closed).toEqual([1]));
  documentStore.getState().close();
});

it('a native failure draws that OCR page in WASM', async () => {
  const { documentStore, nativeOcrRenderer } = await load();
  await documentStore.getState().openBytes({ name: 'c.pdf', bytes: await makeFixture('text') });
  const { doc, file } = documentStore.getState();
  const wasm = fakeWasm();
  const renderer = await nativeOcrRenderer(file!.bytes, undefined, doc!, wasm);
  app.fail = true;
  expect(await renderer.render(0, 300, 0)).toBe(wasmRaster);
  expect(wasm.render).toHaveBeenCalledWith(0, 300, 0);
  renderer.dispose();
  documentStore.getState().close();
});

it('without the native renderer in caps OCR keeps its WASM renderer and nothing native is called', async () => {
  app.pdfRender = null;
  const { documentStore, nativeOcrRenderer } = await load();
  await documentStore.getState().openBytes({ name: 'd.pdf', bytes: await makeFixture('text') });
  const { doc, file } = documentStore.getState();
  const wasm = fakeWasm();
  expect(await nativeOcrRenderer(file!.bytes, undefined, doc!, wasm)).toBe(wasm);
  expect(app.opened).toHaveLength(0);
  documentStore.getState().close();
});

it('a page changed in place leaves the stored bytes behind until the store installs the next document', async () => {
  const { documentStore, storedBytesCurrent } = await load();
  await documentStore
    .getState()
    .openBytes({ name: 'e.pdf', bytes: await makeFixture('two-pages') });
  const doc = documentStore.getState().doc!;
  documentStore.getState().markPageChanged(0);
  expect(storedBytesCurrent(doc)).toBe(false);
  await documentStore.getState().replaceBytes(await makeFixture('two-pages'));
  expect(storedBytesCurrent(documentStore.getState().doc!)).toBe(true);
  expect(storedBytesCurrent(doc)).toBe(false);
  documentStore.getState().close();
});
