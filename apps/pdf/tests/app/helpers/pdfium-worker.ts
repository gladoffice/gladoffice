// SPDX-License-Identifier: Apache-2.0
import { isPdfError } from '@/engine/errors';
import { createMirror, type MirrorRequest, type MirrorResult } from '@/engine/pdfium/mirror';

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
  /** Takes the start of the next operations; none starts them at once. */
  static hold: ((start: () => void) => void) | null = null;
  static last: FakePdfiumWorker | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  stopped = false;
  private mirror = createMirror();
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
      } catch (error) {
        answer = { error: String(error), code: isPdfError(error) ? error.code : 'INTERNAL' };
      }
      if (!this.stopped) this.onmessage?.({ data: { id, ...answer } } as MessageEvent);
    });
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
