// SPDX-License-Identifier: Apache-2.0
// Saves finished in a worker (docs/spec/editors/pdf.md, PDFium off the page thread).
import { randomBytes } from 'node:crypto';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { EditorContext, OfficeFile } from '@gladoffice/platform';
import '../engine/helpers/pdfium';
import { FakePdfiumWorker, isPdfiumWorker } from './helpers/pdfium-worker';
import { mountEditor, type PdfEditorHandle } from '@/web/index';
import { buildClassicPdf, streamBody } from '../engine/text/pdfFixtures';
import { finishedSave } from '@/app/document/finishedSave';
import { pageActions } from '@/app/document/pageActions';
import {
  DocumentOpCancelled,
  readDocument,
  redoEditorOp,
  runDocumentOp,
  undoEditorOp,
} from '@/app/document/runDocumentOp';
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
import { readCanonicalPdf } from '@/engine/pdfdoc/compact';
import { finishEdit, type RawSave } from '@/engine/pdfdoc/finish-save';
import { withLabels } from '@/engine/pdfdoc/page-labels';
import { withoutDeleted } from '@/engine/pdfdoc/scrub';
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
let loads: 'at once' | 'late' | 'never' = 'at once';
const made: FakeWorker[] = [];

const memory = vi.hoisted(() => ({ short: false }));
vi.mock('@/engine/text/pdfdoc/formContent', async (original) => {
  const real = await original<typeof import('@/engine/text/pdfdoc/formContent')>();
  const decodeFormContent: typeof real.decodeFormContent = (...args) => {
    if (memory.short) throw new RangeError('Array buffer allocation failed');
    return real.decodeFormContent(...args);
  };
  return { ...real, decodeFormContent };
});

vi.mock('@/app/App.svelte', () => ({ default: () => ({}) }));
let handle: PdfEditorHandle | undefined;

class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  stopped = false;
  constructor() {
    made.push(this);
    if (loads === 'at once') queueMicrotask(() => this.load());
  }
  load() {
    this.answer({ ready: true });
  }
  private answer(reply: { value?: Uint8Array; [key: string]: unknown }, transfer?: Transferable[]) {
    if (this.stopped) return;
    const data = structuredClone(reply, { transfer: transfer ?? [] });
    // jsdom's clone is an array of another realm; a browser makes it in the page's own
    if (data.value) data.value = new Uint8Array(data.value);
    this.onmessage?.({ data } as MessageEvent);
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
    else queueMicrotask(() => this.fail());
  }
  fail() {
    this.onerror?.({ preventDefault() {}, message: 'gone' } as unknown as ErrorEvent);
  }
  terminate() {
    this.stopped = true;
  }
}

beforeEach(() => {
  plan = 'finish';
  posted = [];
  waiting = [];
  loads = 'at once';
  memory.short = false;
  FakePdfiumWorker.hold = (start) => (plan === 'wait' ? void waiting.push(start) : start());
  vi.stubGlobal(
    'Worker',
    // a constructor's object is what `new` gives
    function (url: URL) {
      return isPdfiumWorker(url) ? new FakePdfiumWorker() : new FakeWorker();
    },
  );
});
afterEach(() => {
  flushSync(() => handle?.dispose());
  handle = undefined;
  vi.restoreAllMocks();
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
/** An operation done on the page, so that its save is finished in a worker. */
const removePage = (page: number) => runDocumentOp('delete', (doc) => deletePages(doc, [page]));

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

it('a worker that dies leaves the clean-up to the page, never out', async () => {
  const doc = await PdfDocument.open(large());
  deletePages(doc, [1]);
  plan = 'die';
  const saved = await finishedSave(() => rawDocument(doc));
  expect(posted).toHaveLength(1);
  expect(sameId(saved)).toBe(sameId(saveDocument(doc)));
  expect(toLatin1(saved)).not.toContain('Pixel1');
  doc.dispose();
});

it('a clean-up short of memory is an error, never the bytes with what was deleted', async () => {
  const doc = await PdfDocument.open(large());
  deletePages(doc, [1]);
  // while the drawings are read, whose errors otherwise say that the file is not readable
  memory.short = true;
  expect(() => saveDocument(doc)).toThrow('Array buffer allocation failed');
  memory.short = false;
  doc.dispose();

  const failing = (message: string) => ({
    pages: new Set<number>(),
    get info(): Set<string> {
      throw new RangeError(message);
    },
  });
  const clean = (message: string) => () =>
    withoutDeleted(bytes, failing(message), () => readCanonicalPdf(bytes));
  const bytes = large();
  expect(clean('Array buffer allocation failed')).toThrow(RangeError);
  // a structure nested too deep to read is a file it cannot read, as before
  expect(clean('Maximum call stack size exceeded')()).toBe(bytes);
});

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
  const doc = await PdfDocument.open(withLabels(large(), ['i', 'A-1', 'A-2', '7'], []));
  deletePages(doc, [1]);
  encryptDocument(doc, { userPassword: 'a', ownerPassword: 'b' });
  const raw = rawDocument(doc);
  expect(raw.readable).toBeDefined();
  const saved = await PdfDocument.open(await finishedSave(() => raw), 'a');
  const plain = toLatin1(saved.saveWithoutSecurity());
  expect(plain).toContain('Pixel0');
  expect(plain).not.toContain('Pixel1');
  expect(saved.allPageInfos().map(({ label }) => label)).toEqual(['i', 'A-2', '7']);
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
    else if (kind === 1 && pages > 2) await removePage(page);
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

/** The editor as the shell holds it, with its save and what the shell says once it is written. */
async function mountLarge() {
  const file: OfficeFile = {
    id: 'large',
    name: 'large.pdf',
    bytes: large(),
    mimeType: 'application/pdf',
    lastModified: 0,
  };
  const context = {
    file,
    platform: { files: {} },
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    onEdit: vi.fn(),
  } as unknown as EditorContext;
  handle = await mountEditor(document.createElement('div'), context);
}
const written = (file: OfficeFile) =>
  flushSync(() =>
    window.dispatchEvent(
      new CustomEvent('gladoffice-save-complete', { detail: { file, clean: true } }),
    ),
  );
const dirty = () => documentStore.getState().dirty;
const tasks = () => new Promise((resolve) => setTimeout(resolve, 20));
/** Holds the next `PdfDocument.open` until the returned function is called. */
function holdOpen() {
  const real = PdfDocument.open.bind(PdfDocument);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const held = vi.spyOn(PdfDocument, 'open').mockImplementationOnce(async (...args) => {
    await gate;
    return real(...args);
  });
  return { held, release };
}
/** A page operation that has not ended, and what ends it. */
async function begin(op: () => Promise<boolean>) {
  plan = 'wait';
  const before = waiting.length;
  const done = op();
  await vi.waitFor(() => expect(waiting.length).toBeGreaterThan(before));
  plan = 'finish';
  return { done, end: waiting.pop()! };
}
const deleteSecond = () => removePage(1);

it('a Save pressed while a page is deleted waits for that and is without the page', async () => {
  await mountLarge();
  const op = await begin(deleteSecond);
  // the shell gives up a save that says nothing for two minutes
  const onProgress = vi.fn();
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const saving = handle!.save({ onProgress });
  await vi.advanceTimersByTimeAsync(119_000);
  expect(onProgress.mock.calls.length).toBeGreaterThan(1);
  op.end();
  expect(await op.done).toBe(true);
  const file = await saving;
  const told = onProgress.mock.calls.length;
  await vi.advanceTimersByTimeAsync(119_000);
  expect(onProgress).toHaveBeenCalledTimes(told);
  vi.useRealTimers();
  expect((await contentsOf(file.bytes)).map(([text]) => text)).toEqual(['Page0', 'Page2', 'Page3']);
  written(file);
  await vi.waitFor(() => expect(dirty()).toBe(false));
  expect(now()).toHaveLength(3);
});

it('a page deleted while a Save is finished or written stays deleted, and unsaved', async () => {
  for (const when of ['finished', 'written'] as const) {
    await mountLarge();
    // turned, so the save has something to take over
    expect(await pageActions.rotate([0], 1)).toBe(true);
    let op: Awaited<ReturnType<typeof begin>>;
    let file: OfficeFile;
    if (when === 'finished') {
      await typeOnFirstPage('Typed');
      plan = 'wait';
      const saving = handle!.save();
      await vi.waitFor(() => expect(waiting).toHaveLength(1));
      const finish = waiting.pop()!;
      op = await begin(deleteSecond);
      finish();
      file = await saving;
      written(file);
    } else {
      file = await handle!.save();
      op = await begin(deleteSecond);
      written(file);
    }
    await tasks();
    op.end();
    expect(await op.done, when).toBe(true);
    await tasks();
    expect(now(), when).toHaveLength(3);
    expect(await contentsOf(file.bytes), when).toHaveLength(4);
    expect(dirty(), when).toBe(true);
    expect(await undoEditorOp(), when).toBe(true);
    expect(now(), when).toHaveLength(4);
    flushSync(() => handle!.dispose());
  }
});

it('a save being taken over holds the document: a deletion is refused, an Undo and a Save wait', async () => {
  await mountLarge();
  expect(await pageActions.rotate([0], 1)).toBe(true);
  const file = await handle!.save();
  const { held, release } = holdOpen();
  written(file);
  await vi.waitFor(() => expect(held).toHaveBeenCalled());
  expect(await deleteSecond()).toBe(false);
  const undone = undoEditorOp();
  const saving = handle!.save();
  await tasks();
  release();
  expect(await undone).toBe(true);
  expect(now().map(([, turn]) => turn)).toEqual([0, 0, 0, 0]);
  expect((await contentsOf((await saving).bytes))[0]).toEqual(['Page0', 0]);
  expect(dirty()).toBe(true);
});

it('a save is taken over once the operation, print or export that was running is through', async () => {
  await mountLarge();
  const reopened = async (until: () => Promise<void>) => {
    expect(await pageActions.rotate([0], 1)).toBe(true);
    const { doc } = documentStore.getState();
    const file = await handle!.save();
    const running = until();
    written(file);
    await tasks();
    // compared here: a failure would print the engine, which refuses that
    expect(documentStore.getState().doc === doc).toBe(true);
    await running;
    await vi.waitFor(() => expect(dirty()).toBe(false));
    expect(documentStore.getState().doc === doc).toBe(false);
  };
  await reopened(async () => {
    const cancelled = runDocumentOp('test', async () => {
      await tasks();
      await tasks();
      throw new DocumentOpCancelled();
    });
    expect(await cancelled).toBe(false);
  });
  await reopened(async () => {
    const read = readDocument('print', async (doc) => {
      await tasks();
      await tasks();
      return doc.pageCount;
    });
    expect(await read).toBe(4);
  });
});

it('random saves, undos, edits and closings during an operation lose nothing and save what was there', async () => {
  let seed = 2412;
  const random = (below: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  type State = ReturnType<typeof now>;
  await mountLarge();
  const count = { save: 0, late: 0, adopted: 0, undo: 0, typed: 0, closed: 0, dead: 0 };
  /** what each Undo is to bring back, as the person made them */
  let past: State[] = [];
  let saved: State = now();
  for (let round = 0; round < 80; round++) {
    const why = `round ${round}`;
    const before = now();
    const page = random(before.length);
    const remove = before.length > 2 && !!random(2);
    const after = remove
      ? before.filter((_, i) => i !== page)
      : before.map(([text, turn], i) => [text, i === page ? (Number(turn) + 1) % 4 : turn]);
    const run = () => (remove ? removePage(page) : pageActions.rotate([page], 1));
    const during = random(6);
    let file: OfficeFile | undefined;
    let expected: State = after as State;
    if (during === 4) {
      // the save before the operation: written, or taken over, when that starts
      file = await handle!.save();
      saved = before;
      if (random(2)) {
        written(file);
        await tasks();
      }
      count.late++;
    }
    const op = await begin(run);
    if (during === 0) {
      const saving = handle!.save();
      // a dead PDFium worker is not started again (named-operations.test.ts)
      if (!remove || !random(5)) op.end();
      else {
        // its worker is gone without an answer: the page ends the operation
        made.filter((worker) => !worker.stopped).forEach((worker) => worker.fail());
        count.dead++;
      }
      file = await saving;
      saved = expected;
      count.save++;
    } else if (during === 1) {
      expect(await undoEditorOp(), why).toBe(false);
      count.undo++;
    } else if (during === 2) {
      await typeOnFirstPage(`Typed${round}`);
      expected = now();
      count.typed++;
    } else if (during === 3) {
      const closing = op.done;
      flushSync(() => handle!.dispose());
      op.end();
      expect(await closing, why).toBe(false);
      await mountLarge();
      past = [];
      saved = now();
      count.closed++;
      continue;
    }
    if (during !== 0) op.end();
    expect(await op.done, why).toBe(during !== 2);
    if (file) {
      expect(await contentsOf(file.bytes), why).toEqual(saved);
      written(file);
      if (random(2)) await tasks();
      count.adopted++;
    }
    expect(now(), why).toEqual(expected);
    if (during === 2) {
      // the text is the editor's own step; taken back, so the steps stay one for one
      expect(await undoEditorOp(), why).toBe(true);
      expect(now(), why).toEqual(before);
      continue;
    }
    past.push(before);
    if (during === 4) expect(dirty(), why).toBe(true);
    if (!random(3)) {
      expect(await undoEditorOp(), why).toBe(true);
      expect(now(), why).toEqual(past.pop());
    }
  }
  while (past.length) {
    expect(await undoEditorOp()).toBe(true);
    expect(now()).toEqual(past.pop());
  }
  for (const [what, times] of Object.entries(count)) expect(times, what).toBeGreaterThan(2);
}, 120_000);

// last: from then on the module leaves every save to the page
it.each(['at once', 'late', 'never'] as const)(
  'a worker that never answers is given a minute, and later saves stay on the page (it loads %s)',
  async (does) => {
    vi.resetModules();
    const { finishedSave: fresh } = await import('@/app/document/finishedSave');
    const doc = await PdfDocument.open(large());
    deletePages(doc, [1]);
    plan = 'wait';
    loads = does;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      let through = false;
      const saving = fresh(() => rawDocument(doc)).finally(() => (through = true));
      while (!posted.length) await vi.advanceTimersByTimeAsync(1);
      await vi.advanceTimersByTimeAsync(50_000);
      if (does === 'late') made.at(-1)!.load();
      await vi.advanceTimersByTimeAsync(9_000);
      expect(through).toBe(false);
      await vi.advanceTimersByTimeAsync(2_000);
      for (const saved of [await saving, await fresh(() => rawDocument(doc))]) {
        expect(sameId(saved)).toBe(sameId(saveDocument(doc)));
        expect(toLatin1(saved)).not.toContain('Pixel1');
      }
      expect(posted).toHaveLength(1);
    } finally {
      vi.useRealTimers();
      doc.dispose();
    }
  },
);
