// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import {
  encryptDocument,
  PERMISSION,
  readPermissions,
  unlockOwner,
} from '@/engine/pdfium/security';
import { documentStore } from '@/app/stores/documentStore';
import { printPages } from '@/app/document/print';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { commitTyped } from '@/app/document/turns';
import { uiStore } from '@/app/stores/uiStore';
import { en } from '@/locales/en';
import { initI18n } from '@/app/i18n.svelte';
import { writeFileSync } from 'node:fs';
import { encodeRgbaAsPng } from '@/engine/text/util/externalImageEdit';
import { insertBlankPage } from '@/engine/pdfium/pages';

let print: ReturnType<typeof vi.fn>;
let drawn: { width: number; height: number }[];
let frames: HTMLIFrameElement[];
beforeEach(async () => {
  await initI18n();
  print = vi.fn();
  drawn = [];
  frames = [];
  uiStore.setState({ errorDialog: null });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    putImageData(image: { width: number; height: number }) {
      drawn.push(image);
    },
  } as unknown as CanvasRenderingContext2D);
  const png = await encodeRgbaAsPng({
    width: 1,
    height: 1,
    rgba: new Uint8Array([255, 0, 0, 255]),
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
    `data:image/png;base64,${Buffer.from(png).toString('base64')}`,
  );
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number,
      ) {}
    },
  );
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
  const createElement = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
    const element = createElement(tag);
    if (tag === 'iframe') {
      frames.push(element as HTMLIFrameElement);
      Object.defineProperty(element, 'contentDocument', {
        value: document.implementation.createHTMLDocument('Print test'),
      });
      Object.defineProperty(element, 'contentWindow', {
        value: Object.assign(new EventTarget(), { focus: vi.fn(), print }),
      });
    }
    return element;
  });
});
afterEach(() => {
  documentStore.getState().close();
  document.querySelectorAll('[data-testid="print-frame"]').forEach((frame) => frame.remove());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
async function restricted(permissions: number) {
  const doc = await PdfDocument.open(await makeFixture('text'));
  encryptDocument(doc, { userPassword: 'reader', ownerPassword: 'owner', permissions });
  const bytes = doc.save();
  doc.dispose();
  await documentStore.getState().openBytes({ name: 'restricted.pdf', bytes }, 'reader');
  return documentStore.getState().doc!;
}

describe('PDF print permission audit', () => {
  it('printing rejects a document whose print permission is denied before rendering', async () => {
    const doc = await restricted(PERMISSION.COPY);
    expect(readPermissions(doc).print).toBe(false);
    expect(await printPages([0], 150)).toBe(false);
    expect(uiStore.getState().errorDialog).not.toBeNull();
    expect(drawn).toHaveLength(0);
    expect(print).not.toHaveBeenCalled();
  });

  it('low-quality print permission prevents high-resolution printing', async () => {
    const doc = await restricted(PERMISSION.PRINT);
    expect(readPermissions(doc).print).toBe(true);
    expect(readPermissions(doc).printHighQuality).toBe(false);
    expect(await printPages([0], 300)).toBe(false);
    expect(uiStore.getState().errorDialog).not.toBeNull();
    expect(drawn).toHaveLength(0);
    expect(print).not.toHaveBeenCalled();
  });

  it.each([96, 150])('low-quality print permission permits %i DPI', async (dpi) => {
    const doc = await restricted(PERMISSION.PRINT);
    const info = doc.pageInfo(0);
    expect(await printPages([0], dpi)).toBe(true);
    expect(drawn).toHaveLength(1);
    expect(drawn[0]!.width).toBe(Math.round((info.width * dpi) / 72));
    expect(print).toHaveBeenCalledOnce();
  });

  it('owner unlock permits high-quality printing without changing source security', async () => {
    const doc = await restricted(PERMISSION.COPY);
    expect(unlockOwner(doc, 'owner')).toBe(true);
    const before = documentStore.getState().file!.bytes;
    const permissions = readPermissions(doc);
    expect(await printPages([0], 300)).toBe(true);
    expect(print).toHaveBeenCalledOnce();
    expect(documentStore.getState().file!.bytes).toBe(before);
    expect(readPermissions(doc)).toEqual(permissions);
    await expect(PdfDocument.open(doc.save())).rejects.toMatchObject({ code: 'NEEDS_PASSWORD' });
    expect(documentStore.getState().dirty).toBe(false);
  });

  it.each(['close', 'revision', 'failed-open'] as const)(
    'a pending print does not invoke the printer after source %s',
    async (change) => {
      await restricted(PERMISSION.PRINT);
      vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(false);
      const pending = printPages([0], 150);
      await vi.waitFor(() =>
        expect(frames[0]?.contentDocument?.images[0]?.onload).toBeTypeOf('function'),
      );
      const img = frames[0]!.contentDocument!.images[0]!;
      if (change === 'close') documentStore.getState().close();
      else if (change === 'revision') documentStore.getState().bump();
      else
        await expect(
          documentStore.getState().openBytes({ name: 'broken.pdf', bytes: new Uint8Array([1]) }),
        ).rejects.toThrow();
      img.dispatchEvent(new Event('load'));
      expect(await pending).toBe(false);
      expect(print).not.toHaveBeenCalled();
      expect(frames[0]!.isConnected).toBe(false);
    },
  );

  it('a failed print image cancels instead of printing incomplete output', async () => {
    await restricted(PERMISSION.PRINT);
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(false);
    const pending = printPages([0], 150);
    await vi.waitFor(() =>
      expect(frames[0]?.contentDocument?.images[0]?.onerror).toBeTypeOf('function'),
    );
    frames[0]!.contentDocument!.images[0]!.dispatchEvent(new Event('error'));
    expect(await pending).toBe(false);
    expect(print).not.toHaveBeenCalled();
  });

  it('a print request while another renders is refused; the running one prints', async () => {
    await documentStore
      .getState()
      .openBytes({ name: 'two-pages.pdf', bytes: await makeFixture('two-pages') });
    const older = printPages([0, 1], 96);
    const newer = printPages([1], 96);
    expect(await newer).toBe(false);
    expect(await older).toBe(true);
    expect(print).toHaveBeenCalledOnce();
    expect(frames.at(-1)!.contentDocument!.images).toHaveLength(2);
  });

  it('two prints asked for while a typed text goes in print once, with the text', async () => {
    await documentStore
      .getState()
      .openBytes({ name: 'two-pages.pdf', bytes: await makeFixture('two-pages') });
    const typed = commitTyped(() =>
      runDocumentOp('typed', (doc) => insertBlankPage(doc, 2, { width: 360, height: 500 }), {
        typing: true,
      }),
    );
    const prints = [printPages([2], 96), printPages([0], 96)];
    expect(await Promise.all([typed, ...prints])).toEqual([true, true, false]);
    expect(print).toHaveBeenCalledOnce();
    expect(frames.at(-1)!.contentDocument!.querySelectorAll('[data-print-page]')).toHaveLength(1);
    expect(drawn.at(-1)!.width).toBe(480);
  });

  it('closing a source cancels an image wait even when the image never loads', async () => {
    await restricted(PERMISSION.PRINT);
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(false);
    const pending = printPages([0], 150);
    await vi.waitFor(() =>
      expect(frames[0]?.contentDocument?.images[0]?.onload).toBeTypeOf('function'),
    );
    documentStore.getState().close();
    expect(await pending).toBe(false);
    expect(print).not.toHaveBeenCalled();
    expect(frames[0]!.isConnected).toBe(false);
  });

  it('mixed-size selections keep each paper size and selected order', async () => {
    await documentStore
      .getState()
      .openBytes({ name: 'mixed.pdf', bytes: await makeFixture('two-pages') });
    insertBlankPage(documentStore.getState().doc!, 2, { width: 360, height: 500 });
    documentStore.getState().bump();
    expect(await printPages([1, 2, 0], 96)).toBe(true);
    const output = frames[0]!.contentDocument!;
    const sheets = [...output.querySelectorAll<HTMLElement>('[data-print-page]')];
    expect(sheets.map((sheet) => [sheet.style.width, sheet.style.height])).toEqual([
      ['842pt', '595pt'],
      ['360pt', '500pt'],
      ['595pt', '842pt'],
    ]);
    const css = output.querySelector('style')!.textContent!;
    sheets.forEach((sheet, index) => {
      expect(sheet.style.getPropertyValue('page')).toBe(`pdf-page-${index}`);
      expect(css).toContain(
        `@page pdf-page-${index} { size: ${sheet.style.width} ${sheet.style.height}; margin: 0; }`,
      );
    });
    expect(output.images).toHaveLength(3);
    // Optional artifact for the separate real Chromium print-to-PDF check.
    if (process.env.PDF_PRINT_HTML_PATH)
      writeFileSync(
        process.env.PDF_PRINT_HTML_PATH,
        `<!doctype html>${output.documentElement.outerHTML}`,
      );
  });

  it('successful print keeps its frame until that frame receives afterprint', async () => {
    await restricted(PERMISSION.PRINT);
    expect(await printPages([0], 150)).toBe(true);
    expect(frames[0]!.isConnected).toBe(true);
    frames[0]!.contentWindow!.dispatchEvent(new Event('afterprint'));
    expect(frames[0]!.isConnected).toBe(false);
  });

  it('source close cleans a completed request even if afterprint never arrives', async () => {
    await restricted(PERMISSION.PRINT);
    expect(await printPages([0], 150)).toBe(true);
    documentStore.getState().close();
    expect(frames[0]!.isConnected).toBe(false);
  });

  it('a print invocation failure removes its frame and reports the error', async () => {
    await restricted(PERMISSION.PRINT);
    print.mockImplementationOnce(() => {
      throw new Error('Print unavailable');
    });
    expect(await printPages([0], 150)).toBe(false);
    expect(frames[0]!.isConnected).toBe(false);
    expect(uiStore.getState().errorDialog?.message).toBe(en['dialogs.error.unexpected']);
  });

  it('a late afterprint from an older request never removes a newer frame', async () => {
    await restricted(PERMISSION.PRINT);
    expect(await printPages([0], 96)).toBe(true);
    expect(await printPages([0], 150)).toBe(true);
    expect(frames[0]!.isConnected).toBe(true);
    expect(frames[1]!.isConnected).toBe(true);
    frames[0]!.contentWindow!.dispatchEvent(new Event('afterprint'));
    expect(frames[0]!.isConnected).toBe(false);
    expect(frames[1]!.isConnected).toBe(true);
    frames[1]!.contentWindow!.dispatchEvent(new Event('afterprint'));
    expect(frames[1]!.isConnected).toBe(false);
  });

  it('printing rejects an active open intent while the old document remains visible', async () => {
    await restricted(PERMISSION.PRINT);
    documentStore.setState({ loading: true });
    expect(await printPages([0], 150)).toBe(false);
    expect(print).not.toHaveBeenCalled();
    expect(drawn).toHaveLength(0);
  });
});
