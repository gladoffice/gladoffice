// SPDX-License-Identifier: Apache-2.0
import { createMirror, type MirrorRequest, type MirrorResult } from '@/engine/pdfium/mirror';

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
    const { id, request } = structuredClone(message, { transfer });
    // jsdom's clone is an array of another realm; a browser makes it in the worker's own
    if ('bytes' in request) request.bytes = new Uint8Array(request.bytes);
    this.queue = this.queue.then(async () => {
      if (request.type === 'run') {
        FakePdfiumWorker.ran.push(request.name);
        const { hold } = FakePdfiumWorker;
        if (hold) await new Promise<void>(hold);
      }
      if (this.stopped) return;
      let answer: { value: MirrorResult } | { error: string };
      try {
        answer = { value: (await this.mirror.handle(request)).value };
      } catch (error) {
        answer = { error: String(error) };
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
