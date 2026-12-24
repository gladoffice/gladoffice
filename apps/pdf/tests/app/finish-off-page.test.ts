// SPDX-License-Identifier: Apache-2.0
// Saves finished in a worker (docs/spec/editors/pdf.md, PDFium off the page thread).
import { randomBytes } from 'node:crypto';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { buildClassicPdf, streamBody } from '../engine/text/pdfFixtures';
import { finishedSave } from '@/app/document/finishedSave';
import { pageActions } from '@/app/document/pageActions';
import { redoEditorOp, undoEditorOp } from '@/app/document/runDocumentOp';
import { rawDocument, saveDocument } from '@/app/document/saveDocument';
import {
  attachToCurrentDocument,
  currentDocumentBytes,
  detachEditor,
  editorStore,
} from '@/app/editor/editorSession';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { viewStore } from '@/app/stores/viewStore';
import { finishEdit, type RawSave } from '@/engine/pdfdoc/finish-save';
import { PdfDocument } from '@/engine/pdfium/document';
import { deletePages } from '@/engine/pdfium/pages';
import { encryptDocument } from '@/engine/pdfium/security';
import { extractPageText } from '@/engine/pdfium/text';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { rawEdit, readPage } from '@/engine/text/session';

/** What the workers do with the next saves. */
let plan: 'finish' | 'die' | 'wait' = 'finish';
let posted: { size: number; moved: boolean }[] = [];
let waiting: (() => void)[] = [];
const made: FakeWorker[] = [];

class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  stopped = false;
  constructor() {
    made.push(this);
    queueMicrotask(() => this.answer({ ready: true }));
  }
  private answer(data: unknown, transfer: Transferable[] = []) {
    if (!this.stopped)
      this.onmessage?.({ data: structuredClone(data, { transfer }) } as MessageEvent);
  }
  postMessage(message: { id: number; request: RawSave }, transfer: Transferable[]) {
    const size = message.request.bytes.length;
    const { id, request } = structuredClone(message, { transfer });
    posted.push({ size, moved: message.request.bytes.length === 0 });
    const finish = async () => {
      const value = await finishEdit(request);
      this.answer({ id, ok: true, value }, [value.buffer as ArrayBuffer]);
    };
    if (plan === 'wait') waiting.push(() => void finish());
    else if (plan === 'finish') void finish();
    else
      queueMicrotask(() =>
        this.onerror?.({ preventDefault() {}, message: 'gone' } as unknown as ErrorEvent),
      );
  }
  terminate() {
    this.stopped = true;
  }
}

beforeEach(() => {
  plan = 'finish';
  posted = [];
  waiting = [];
  vi.stubGlobal('Worker', FakeWorker);
});
afterEach(() => {
  detachEditor();
  viewStore.getState().setTool('hand');
  documentStore.getState().close();
  vi.unstubAllGlobals();
});

const PAGES = 4;
/** Pages that say PageN, each with a picture of its own: a file above the size a worker takes. */
const large = () =>
  buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      {
        num: 2,
        body: `<< /Type /Pages /Count ${PAGES} /MediaBox [0 0 300 300] /Kids [${Array.from({ length: PAGES }, (_, i) => `${10 + i} 0 R`).join(' ')}] >>`,
      },
      { num: 3, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
      ...Array.from({ length: PAGES }, (_, i) => [
        {
          num: 10 + i,
          body: `<< /Type /Page /Parent 2 0 R /Contents ${20 + i} 0 R /Resources << /Font << /F1 3 0 R >> /XObject << /Im 3${i} 0 R >> >> >>`,
        },
        {
          num: 20 + i,
          body: streamBody(
            '',
            `BT /F1 18 Tf 20 250 Td (Page${i}) Tj ET q 90 0 0 90 20 20 cm /Im Do Q`,
          ),
        },
        {
          num: 30 + i,
          body: streamBody(
            '/Type /XObject /Subtype /Image /Width 600 /Height 600 /ColorSpace /DeviceGray /BitsPerComponent 8',
            `Pixel${i}${randomBytes(360_000).toString('latin1')}`.slice(0, 360_000),
          ),
        },
      ]).flat(),
    ],
    1,
  );

const open = (bytes = large()) => documentStore.getState().openBytes({ name: 'large.pdf', bytes });

/** PDFium makes half of the file ID anew at each write. */
const sameId = (bytes: Uint8Array) => toLatin1(bytes).replace(/\/ID ?\[[^\]]*\]/, '/ID');

/** Each page's text and rotation. */
const contents = (doc: PdfDocument) =>
  Array.from({ length: doc.pageCount }, (_, i) => [
    extractPageText(doc, i).trim(),
    doc.pageInfo(i).rotation,
  ]);
const contentsOf = async (bytes: Uint8Array) => {
  const doc = await PdfDocument.open(bytes);
  const read = contents(doc);
  doc.dispose();
  return read;
};
const now = () => contents(documentStore.getState().doc!);

async function typeOnFirstPage(next: string) {
  await attachToCurrentDocument();
  viewStore.getState().setTool('edit');
  const run = readPage(editorStore, 0).runs[0]!;
  flushSync(() =>
    editorStore.dispatch(new EditTextCommand({ pageIndex: 0, runId: run.id, nextText: next })),
  );
}

it('a save finished in a worker has the bytes of one finished on the page, and is moved there', async () => {
  const doc = await PdfDocument.open(large());
  deletePages(doc, [1]);
  const saved = await finishedSave(() => rawDocument(doc));
  expect(posted).toEqual([{ size: expect.any(Number), moved: true }]);
  expect(sameId(saved)).toBe(sameId(saveDocument(doc)));
  expect(toLatin1(saved)).not.toContain('Pixel1');
  doc.dispose();
});

it.each(['die', 'wait'] as const)(
  'a worker that dies leaves the clean-up to the page, never out, also without a word (%s)',
  async (how) => {
    const doc = await PdfDocument.open(large());
    deletePages(doc, [1]);
    plan = how;
    if (how === 'wait') vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const saving = finishedSave(() => rawDocument(doc));
      if (how === 'wait') {
        while (!posted.length) await vi.advanceTimersByTimeAsync(1);
        await vi.advanceTimersByTimeAsync(61_000);
      }
      const saved = await saving;
      expect(posted).toHaveLength(1);
      expect(sameId(saved)).toBe(sameId(saveDocument(doc)));
      expect(toLatin1(saved)).not.toContain('Pixel1');
    } finally {
      vi.useRealTimers();
      doc.dispose();
    }
  },
);

it('a save that the page cannot finish either fails, and hands over nothing', async () => {
  const doc = await PdfDocument.open(large());
  plan = 'die';
  let writes = 0;
  const saving = finishedSave(() => {
    if (++writes > 1) throw new Error('no memory');
    return rawDocument(doc);
  });
  await expect(saving).rejects.toThrow('no memory');
  doc.dispose();
});

it('a page deleted from a file protected in the same session is in no object of the save', async () => {
  const doc = await PdfDocument.open(large());
  deletePages(doc, [1]);
  encryptDocument(doc, { userPassword: 'a', ownerPassword: 'b' });
  const raw = rawDocument(doc);
  expect(raw.readable).toBeDefined();
  const saved = await PdfDocument.open(await finishedSave(() => raw), 'a');
  const plain = toLatin1(saved.saveWithoutSecurity());
  expect(plain).toContain('Pixel0');
  expect(plain).not.toContain('Pixel1');
  saved.dispose();
  doc.dispose();
});

it('a Save does not wait behind a recovery copy, which stops when it is told to', async () => {
  await open();
  await typeOnFirstPage('Typed');
  plan = 'wait';
  const stop = new AbortController();
  const recovery = currentDocumentBytes(undefined, stop.signal);
  const stopped = expect(recovery).rejects.toMatchObject({ name: 'AbortError' });
  await vi.waitFor(() => expect(waiting).toHaveLength(1));
  plan = 'finish';
  const saved = await currentDocumentBytes();
  expect((await contentsOf(saved!))[0]![0]).toBe('Typed');
  stop.abort();
  await stopped;
});

it('an edit made while an undo waits for its worker is kept, and the undo gives way', async () => {
  await open();
  expect(await pageActions.rotate([0], 1)).toBe(true);
  await typeOnFirstPage('Typed');
  // the edits so far are no steps of the editor, so the undo takes back the rotation
  editorStore.history.clear();
  plan = 'wait';
  const undone = undoEditorOp();
  await vi.waitFor(() => expect(waiting).toHaveLength(1));
  await typeOnFirstPage('Later');
  waiting.pop()!();
  expect(await undone).toBe(false);
  expect(now()[0]).toEqual(['Later', 1]);
  expect(historyStore.getState().past).toHaveLength(1);
});

it('random edits, saves, undos, edits during a save and dead workers save what was there', async () => {
  // a fixed seed (mulberry32), so a failure can be run again
  let seed = 1224;
  const random = (below: number) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
  await open();
  const done = { edit: 0, undo: 0, during: 0, dead: 0 };
  for (let step = 0; step < 60; step++) {
    plan = random(4) ? 'finish' : 'die';
    if (plan === 'die') done.dead++;
    const pages = documentStore.getState().pages.length;
    const page = random(pages);
    const kind = random(7);
    if (kind === 0) await pageActions.rotate([page], 1);
    else if (kind === 1 && pages > 2) await pageActions.delete([page]);
    else if (kind === 2 && pages < 6) await pageActions.duplicate([page]);
    else if (kind === 3) done.undo += Number(await undoEditorOp());
    else if (kind === 4) await redoEditorOp();
    else {
      await typeOnFirstPage(`Step${step}`);
      done.edit++;
    }
    const editor = editorStore.document;
    const { doc, synced, file } = documentStore.getState();
    const before = now();
    const raw = editor ? rawEdit(editor) : synced ? file!.bytes : rawDocument(doc!);
    const onPage = raw instanceof Uint8Array ? raw : await finishEdit(raw);
    let read: ReturnType<typeof now> = [];
    const saving = currentDocumentBytes(() => (read = now()));
    if (!random(3)) {
      await vi.waitFor(() => expect(read).not.toEqual([]));
      if (plan === 'finish') {
        await typeOnFirstPage(`During${step}`);
        done.during++;
      }
    }
    const saved = (await saving)!;
    expect(read, `step ${step}`).toEqual(before);
    expect(await contentsOf(saved), `step ${step}`).toEqual(before);
    expect(sameId(saved), `step ${step}`).toBe(sameId(onPage));
  }
  for (const count of Object.values(done)) expect(count).toBeGreaterThan(3);
  expect(made.length).toBeGreaterThan(1);
}, 120_000);
