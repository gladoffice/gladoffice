// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest';

// a renderer whose clone never reports back, as when the clone frame is removed
const render = vi.hoisted(() => vi.fn(() => new Promise<never>(() => {})));
vi.mock('html2canvas', () => ({ default: render }));
vi.mock('@/engine/pdfium/create', () => ({
  A4: { width: 595, height: 842 },
  LETTER: { width: 612, height: 792 },
  createBlankDocument: async () => new Uint8Array(),
}));
vi.mock('@/engine/pdfium/document', () => ({
  PdfDocument: { open: async () => ({ dispose: () => {} }) },
}));

it('Cancel releases an HTML conversion whose renderer never finishes, and stops polling its clone', async () => {
  // jsdom has no FontFaceSet, and the frame's document has its own Document prototype
  const contentDocument = Object.getOwnPropertyDescriptor(
    HTMLIFrameElement.prototype,
    'contentDocument',
  )!;
  vi.spyOn(HTMLIFrameElement.prototype, 'contentDocument', 'get').mockImplementation(function (
    this: HTMLIFrameElement,
  ) {
    const doc = contentDocument.get!.call(this) as Document | null;
    if (doc && !('fonts' in doc))
      Object.defineProperty(doc, 'fonts', { value: { ready: Promise.resolve() } });
    return doc;
  });
  const { htmlToPdf } = await import('@/engine/convert/html');
  const clear = vi.spyOn(globalThis, 'clearInterval');
  const controller = new AbortController();
  const done = htmlToPdf('<p>hello</p>', { pageSize: 'a4', margin: 36, signal: controller.signal });
  await vi.waitFor(() => expect(render).toHaveBeenCalled());
  controller.abort(new DOMException('Cancelled', 'AbortError'));
  await expect(done).rejects.toThrow('Cancelled');
  expect(clear).toHaveBeenCalled();
  expect(document.querySelector('iframe[sandbox]')).toBeNull();
  vi.restoreAllMocks();
});
