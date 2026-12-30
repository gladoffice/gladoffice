// SPDX-License-Identifier: Apache-2.0
/**
 * The page's end of the PDFium worker (`pdfium.worker.ts`, `mirror.ts`): an id per request,
 * bitmaps and pictures transferred back, every waiting call refused when the worker fails.
 * No timeout: a render or a search ends, and the page never waits on one.
 */
import { isStaleChunkError } from '@gladoffice/platform/stale-chunk';
import { PdfError } from '../errors';
import type { MirrorRequest, MirrorResult } from './mirror';

export interface PdfiumWorker {
  call<T extends MirrorResult>(request: MirrorRequest, transfer?: Transferable[]): Promise<T>;
  /** False once the worker failed or was disposed; a new one is needed then. */
  readonly alive: boolean;
  /** Its script has run: when it fails now, it is not for want of workers. */
  readonly started: boolean;
  /** Told when its script runs and at each page of a redaction. */
  onProgress: (() => void) | null;
  dispose(): void;
}

/** A new PDFium worker, or null where there is no Worker (Node, tests). */
export function createPdfiumWorker(): PdfiumWorker | null {
  if (typeof Worker === 'undefined') return null;
  const worker = new Worker(new URL('./pdfium.worker.ts', import.meta.url), { type: 'module' });
  let serial = 0;
  let alive = true;
  let started = false;
  const waiting = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  const fail = (error: Error) => {
    alive = false;
    worker.terminate();
    for (const entry of waiting.values()) entry.reject(error);
    waiting.clear();
  };
  type Answer = { id: number; value?: unknown; error?: string; code: PdfError['code'] };
  worker.onmessage = ({ data }: MessageEvent<Answer>) => {
    started = true;
    if (!data.id) client.onProgress?.();
    const entry = waiting.get(data.id);
    if (!entry) return;
    waiting.delete(data.id);
    if (data.error === undefined) {
      entry.resolve(data.value ?? null);
      return;
    }
    // it keeps a failed import() failed: only a new worker asks the network again
    if (!waiting.size && isStaleChunkError(data.error)) fail(new Error(data.error));
    entry.reject(new PdfError(data.code, data.error));
  };
  worker.onerror = (event) => {
    event.preventDefault();
    fail(new Error(event.message || 'The PDFium worker failed'));
  };
  worker.onmessageerror = () => fail(new Error('Cannot read the PDFium worker reply'));
  const client: PdfiumWorker = {
    onProgress: null,
    get alive() {
      return alive;
    },
    get started() {
      return started;
    },
    call<T extends MirrorResult>(request: MirrorRequest, transfer: Transferable[] = []) {
      return new Promise<T>((resolve, reject) => {
        if (!alive) {
          reject(new Error('The PDFium worker was stopped'));
          return;
        }
        const id = ++serial;
        waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
        try {
          worker.postMessage({ id, request }, transfer);
        } catch (error) {
          waiting.delete(id);
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    },
    dispose() {
      if (alive) fail(new Error('The PDFium worker was stopped'));
    },
  };
  return client;
}
