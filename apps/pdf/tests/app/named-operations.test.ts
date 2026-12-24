// SPDX-License-Identifier: Apache-2.0
// Operations done in the PDFium worker (docs/spec/editors/pdf.md, PDFium off the page thread).
import '../engine/helpers/pdfium';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { numberedPages } from '../engine/helpers/page-tools';
import { FakePdfiumWorker, isPdfiumWorker } from './helpers/pdfium-worker';
import { operate, type OperationCall } from '@/app/document/operations';
import { pageActions } from '@/app/document/pageActions';
import { redoDocumentOp, undoDocumentOp } from '@/app/document/runDocumentOp';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { uiStore } from '@/app/stores/uiStore';
import { addAttachment } from '@/engine/pdfium/attachments';
import { PdfDocument } from '@/engine/pdfium/document';
import { encryptDocument } from '@/engine/pdfium/security';
import { extractPageText } from '@/engine/pdfium/text';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';

let starts: (() => void)[] = [];
beforeEach(() => {
  FakePdfiumWorker.ran = [];
  FakePdfiumWorker.hold = null;
  starts = [];
  vi.stubGlobal('Worker', function (url: URL) {
    // no worker for saves: the page finishes those
    if (!isPdfiumWorker(url)) throw new Error('none');
    return new FakePdfiumWorker();
  });
});
afterEach(() => {
  documentStore.getState().close();
  uiStore.setState({ errorDialog: null });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const PAGES = 5;
/** Above the size that an operation goes to the worker with. */
async function open(password?: string) {
  const doc = await PdfDocument.open(await numberedPages(PAGES));
  addAttachment(doc, 'large.bin', new Uint8Array(randomBytes(600_000)));
  if (password) encryptDocument(doc, { userPassword: password, ownerPassword: `${password}!` });
  const bytes = doc.save();
  doc.dispose();
  await documentStore.getState().openBytes({ name: 'large.pdf', bytes }, password);
}
const pages = () => {
  const doc = documentStore.getState().doc!;
  return Array.from({ length: doc.pageCount }, (_, i) => [
    extractPageText(doc, i).trim(),
    doc.pageInfo(i).rotation,
  ]);
};
const names = () => pages().map(([text]) => text);
const bytesNow = () => documentStore.getState().file!.bytes;
/** PDFium makes half of the file ID anew at each write. */
const sameId = (bytes: Uint8Array) => toLatin1(bytes).replace(/\/ID ?\[[^\]]*\]/, '/ID');
async function readable(bytes: Uint8Array, password: string) {
  const doc = await PdfDocument.open(bytes, password);
  const plain = sameId(doc.saveWithoutSecurity());
  doc.dispose();
  return plain;
}
const steps = () => historyStore.getState().past.length;
const BACK = ['P05', 'P04', 'P03', 'P02', 'P01'];

/** Asks for an operation and stops it as the worker begins. */
async function begin(operation: () => Promise<boolean>) {
  FakePdfiumWorker.hold = (start) => starts.push(start);
  const done = operation();
  await vi.waitFor(() => expect(starts).toHaveLength(1));
  FakePdfiumWorker.hold = null;
  return { done, start: starts.pop()! };
}

it('random operations, undos and redos have the bytes of the same done on the page', async () => {
  let seed = 1224;
  const random = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
  for (const password of [undefined, 'secret']) {
    await open(password);
    let asked = 0;
    for (let round = 0; round < 25; round++) {
      const kind = random(5);
      if (kind === 0) await undoDocumentOp();
      else if (kind === 1) await redoDocumentOp();
      else {
        const all = Array.from({ length: PAGES }, (_, i) => i);
        const order = [...all];
        for (let i = PAGES - 1; i > 0; i--) {
          const j = random(i + 1);
          [order[i], order[j]] = [order[j]!, order[i]!];
        }
        const some = all.filter(() => random(3));
        const turns = 1 + random(3);
        const call: Pick<OperationCall, 'name' | 'args'> =
          kind === 2
            ? { name: 'reorder', args: [order, !!password] }
            : { name: 'rotate', args: [some, turns] };
        const onPage = await operate({ ...call, bytes: bytesNow(), password });
        const before = steps();
        const done = kind === 2 ? pageActions.reorder(order) : pageActions.rotate(some, turns);
        expect(await done, `round ${round}`).toBe(true);
        // two writes of a protected document never agree: each draws the ciphers' first blocks anew
        const [worker, page] = await Promise.all(
          [bytesNow(), onPage].map(async (bytes) =>
            password ? readable(bytes, password) : sameId(bytes),
          ),
        );
        expect(worker === page, `round ${round}`).toBe(true);
        expect(steps() - before).toBe(order.some((v, i) => v !== i) || kind !== 2 ? 1 : 0);
        asked++;
      }
    }
    expect(FakePdfiumWorker.ran.splice(0)).toHaveLength(asked);
  }
}, 60_000);

it('an operation in the worker is one step, and what is asked for meanwhile waits or is refused', async () => {
  await open();
  const op = await begin(() => pageActions.reverse());
  expect(uiStore.getState()).toMatchObject({ busy: 'reorder', inert: true });
  expect(await pageActions.rotate([0], 1)).toBe(false);
  expect(names()[0]).toBe('P01');
  op.start();
  expect(await op.done).toBe(true);
  expect(names()).toEqual(BACK);
  expect(steps()).toBe(1);
  expect(await undoDocumentOp()).toBe(true);
  expect(names()[0]).toBe('P01');
});

it('pages in the order they have are no step, and a protected document keeps its password', async () => {
  await open('secret');
  expect(await pageActions.reorder([0, 1, 2, 3, 4])).toBe(true);
  expect(steps()).toBe(0);
  expect(await pageActions.reverse()).toBe(true);
  expect(names()).toEqual(BACK);
  await expect(PdfDocument.open(bytesNow())).rejects.toMatchObject({ code: 'NEEDS_PASSWORD' });
  expect(FakePdfiumWorker.ran).toEqual(['reorder', 'reorder']);
});

it.each(['closed', 'replaced'] as const)(
  'a document %s while the worker has its bytes gets nothing of them',
  async (how) => {
    await open();
    const op = await begin(() => pageActions.reverse());
    if (how === 'closed') documentStore.getState().close();
    else await documentStore.getState().openBytes({ ...documentStore.getState().file! });
    op.start();
    expect(await op.done).toBe(false);
    if (how === 'replaced') expect(names()[0]).toBe('P01');
    expect(steps()).toBe(0);
    expect(uiStore.getState()).toMatchObject({ busy: null, inert: false, errorDialog: null });
  },
);

it('an operation the worker refuses says why, and changes nothing', async () => {
  await open();
  const before = bytesNow();
  expect(await pageActions.rotate([99], 1)).toBe(false);
  expect(FakePdfiumWorker.ran).toEqual(['rotate']);
  expect(uiStore.getState().errorDialog).not.toBeNull();
  expect(bytesNow()).toBe(before);
});

it.each(['dies', 'gives no answer for a minute'] as const)(
  'a worker that %s leaves the operation to the page, and the next file has one again',
  async (how) => {
    await open();
    if (how !== 'dies') vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    FakePdfiumWorker.hold = (start) => starts.push(start);
    let through = false;
    const done = pageActions.reverse().finally(() => (through = true));
    while (!FakePdfiumWorker.ran.length) await Promise.resolve();
    if (how === 'dies') FakePdfiumWorker.last!.fail();
    else {
      await vi.advanceTimersByTimeAsync(59_000);
      expect(through).toBe(false);
      await vi.advanceTimersByTimeAsync(2_000);
    }
    expect(await done).toBe(true);
    vi.useRealTimers();
    expect(names()).toEqual(BACK);
    expect(steps()).toBe(1);
    // nobody waits for it twice
    expect(await pageActions.reverse()).toBe(true);
    expect(FakePdfiumWorker.ran).toEqual(['reorder']);
    FakePdfiumWorker.hold = null;
    documentStore.getState().close();
    await open();
    expect(await pageActions.reverse()).toBe(true);
    expect(FakePdfiumWorker.ran).toEqual(['reorder', 'reorder']);
  },
);
