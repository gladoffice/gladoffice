// SPDX-License-Identifier: Apache-2.0
/** The PDF editor's PDFium worker: answers `mirror.ts` requests in the order they came. */
import { isPdfError } from '../errors';
import { createMirror, type MirrorRequest } from './mirror';

const host = globalThis as unknown as {
  onmessage: (event: MessageEvent<{ id: number; request: MirrorRequest }>) => void;
  postMessage(value: unknown, transfer?: Transferable[]): void;
};
// no request's id: tells the client that this script runs, and goes on
const goesOn = () => host.postMessage({ id: 0 });
const mirror = createMirror(goesOn);
let queue: Promise<void> = Promise.resolve();
goesOn();
host.onmessage = ({ data: { id, request } }) => {
  // one request at a time: an open's await must not let a render reach the old document
  queue = queue.then(async () => {
    try {
      const { value, transfer } = await mirror.handle(request);
      host.postMessage({ id, value }, transfer);
    } catch (error) {
      host.postMessage({
        id,
        error: error instanceof Error ? error.message : String(error),
        code: isPdfError(error) ? error.code : 'INTERNAL',
      });
    }
  });
};
