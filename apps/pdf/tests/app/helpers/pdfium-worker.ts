// SPDX-License-Identifier: Apache-2.0
import { expect, vi } from 'vitest';
import { operate } from '@/app/document/operations';
import { documentStore } from '@/app/stores/documentStore';
import { isPdfError } from '@/engine/errors';
import { PdfDocument } from '@/engine/pdfium/document';
import type { Rect } from '@/engine/pdfium/links';
import { createMirror, type MirrorRequest, type MirrorResult } from '@/engine/pdfium/mirror';
import type { Redacted } from '@/engine/pdfium/text-places';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';

/** jsdom's clones are arrays of another realm; a browser makes them in the worker's own. */
function ownRealm(value: unknown): unknown {
  if (ArrayBuffer.isView(value)) return new Uint8Array(value as Uint8Array);
  if (Array.isArray(value)) return Array.from(value, ownRealm);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, ownRealm(item)]));
}

/** `pdfium.worker.ts` in this thread, with a real `mirror.ts`; what it is asked to `run` can wait. */
export class FakePdfiumWorker {
  static ran: string[] = [];
  /** Those of them that it did, and did not leave to the page. */
  static did: string[] = [];
  /** Takes the start of the next operations; none starts them at once. */
  static hold: ((start: () => void) => void) | null = null;
  static last: FakePdfiumWorker | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  stopped = false;
  private mirror = createMirror(() => this.goesOn());
  private queue = Promise.resolve();

  constructor() {
    FakePdfiumWorker.last = this;
  }
  postMessage(message: { id: number; request: MirrorRequest }, transfer: Transferable[]) {
    const { id, request } = ownRealm(structuredClone(message, { transfer })) as typeof message;
    this.queue = this.queue.then(async () => {
      let answer: { value: MirrorResult } | { error: string; code: string };
      try {
        if (request.type === 'run') {
          FakePdfiumWorker.ran.push(request.name);
          const { hold } = FakePdfiumWorker;
          if (hold) await new Promise<void>(hold);
        }
        if (this.stopped) return;
        answer = { value: (await this.mirror.handle(request)).value };
        if (request.type === 'run') FakePdfiumWorker.did.push(request.name);
      } catch (error) {
        answer = {
          error: (error as Error).message,
          code: isPdfError(error) ? error.code : 'INTERNAL',
        };
      }
      if (!this.stopped) this.onmessage?.({ data: { id, ...answer } } as MessageEvent);
    });
  }
  goesOn() {
    if (!this.stopped) this.onmessage?.({ data: { id: 0 } } as MessageEvent);
  }
  fail() {
    this.onerror?.({ preventDefault() {}, message: 'gone' } as unknown as ErrorEvent);
  }
  terminate() {
    this.stopped = true;
    this.mirror.dispose();
  }
}

export const isPdfiumWorker = (url: string | URL) => String(url).includes('pdfium.worker');

/** Operations go to a `FakePdfiumWorker`; none for saves, which the page finishes. */
export function stubPdfiumWorker() {
  FakePdfiumWorker.ran = [];
  FakePdfiumWorker.did = [];
  FakePdfiumWorker.hold = null;
  vi.stubGlobal('Worker', function (url: URL) {
    if (!isPdfiumWorker(url)) throw new Error('none');
    return new FakePdfiumWorker();
  });
}

/** PDFium makes half of the file ID anew at each write, and dates a document it creates. */
export const sameId = (bytes: Uint8Array) =>
  toLatin1(bytes)
    .replace(/\/ID ?\[[^\]]*\]/, '/ID')
    .replace(/\/CreationDate ?\(D:\d+\)/, '/CreationDate');
export async function readable(bytes: Uint8Array, password: string) {
  const doc = await PdfDocument.open(bytes, password);
  const plain = sameId(doc.saveWithoutSecurity());
  doc.dispose();
  return plain;
}

/** Applies redactions in the worker, and expects the bytes and the answer of the same on the page. */
export async function redactBothWays(
  apply: () => Promise<Redacted | null>,
  rasterizePages: boolean,
  areas: { index: number; rect: Rect }[],
  why?: string,
): Promise<Redacted | null> {
  const { file, password } = documentStore.getState();
  const args = [rasterizePages, areas];
  const page = await operate({ name: 'redact', args, bytes: file!.bytes, password });
  FakePdfiumWorker.ran = [];
  const done = await apply();
  expect(FakePdfiumWorker.ran, why).toEqual(['redact']);
  const { pictures, removed } = page;
  expect(done, why).toMatchObject({ pictures: pictures.map((index) => index + 1), removed });
  // two writes of a protected document never agree: each draws the ciphers' first blocks anew
  const [inWorker, onPage] = await Promise.all(
    [documentStore.getState().file!.bytes, page.bytes].map(async (bytes) =>
      password ? readable(bytes, password) : sameId(bytes),
    ),
  );
  expect(inWorker === onPage, why ?? 'the bytes of the page').toBe(true);
  return done;
}
