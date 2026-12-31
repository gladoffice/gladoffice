// SPDX-License-Identifier: Apache-2.0
// Operations done in the PDFium worker (docs/spec/editors/pdf.md, PDFium off the page thread).
import '../engine/helpers/pdfium';
import { randomBytes } from 'node:crypto';
import { unzipSync } from 'fflate';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { numberedPages } from '../engine/helpers/page-tools';
import { FakePdfiumWorker, readable, sameId, stubPdfiumWorker } from './helpers/pdfium-worker';
import { preparePdfOutput } from '@/app/ai/page-executor';
import { annotationActions } from '@/app/annotations/annotationActions';
import { operate, type OperationCall } from '@/app/document/operations';
import { pageActions } from '@/app/document/pageActions';
import { pdfEdits } from '@/app/document/edits';
import { DocumentOpCancelled, redoDocumentOp, undoDocumentOp } from '@/app/document/runDocumentOp';
import { saveDocument } from '@/app/document/saveDocument';
import { bookmarkActions } from '@/app/navigation/bookmark-actions';
import { protectActions } from '@/app/protect/protectActions';
import { annotationStore } from '@/app/stores/annotationStore';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { uiStore } from '@/app/stores/uiStore';
import { formActions } from '@/app/forms/formActions';
import { initI18n, t } from '@/app/i18n.svelte';
import { PdfError } from '@/engine/errors';
import { withLabels } from '@/engine/pdfdoc/page-labels';
import {
  addReply,
  ANNOT,
  createAnnotation,
  deleteAnnotation,
  updateAnnotation,
  type AnnotationSpec,
} from '@/engine/pdfium/annots';
import { addAttachment } from '@/engine/pdfium/attachments';
import { writeBookmarks } from '@/engine/pdfium/bookmarks';
import { PdfDocument } from '@/engine/pdfium/document';
import { createField, FIELD, setFieldValue } from '@/engine/pdfium/forms';
import { clearMetadata } from '@/engine/pdfium/metadata';
import { markAreaRedaction, markTextRedaction } from '@/engine/pdfium/redact';
import { createSelfSignedId, signDocument } from '@/engine/sign';
import { sameBytes } from '@gladoffice/platform/same-bytes';
import { getPlatform, setPlatform, type OpenedFile } from '@/platform';
import { encryptDocument } from '@/engine/pdfium/security';
import { extractPageText } from '@/engine/pdfium/text';

let starts: (() => void)[] = [];
beforeEach(() => {
  starts = [];
  stubPdfiumWorker();
});
afterEach(() => {
  documentStore.getState().close();
  uiStore.setState({ errorDialog: null });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const PAGES = 5;
/** Above the size that an operation goes to the worker with. */
async function open(password?: string, change?: (doc: PdfDocument) => void) {
  const labelled = withLabels(await numberedPages(PAGES), ['i', 'ii', '1', '2', 'A-1'], []);
  const doc = await PdfDocument.open(labelled);
  change?.(doc);
  addAttachment(doc, 'data.bin', new Uint8Array(randomBytes(600_000)));
  if (password) encryptDocument(doc, { userPassword: password, ownerPassword: `${password}!` });
  const bytes = doc.save();
  doc.dispose();
  await documentStore.getState().openBytes({ name: 'large.pdf', bytes }, password);
}
/** A form with a value, and a note. */
function fill(doc: PdfDocument, value: string) {
  const rect = { left: 20, bottom: 100, right: 160, top: 120 };
  createField(doc, 1, { type: FIELD.TEXTFIELD, name: 'name', rect });
  setFieldValue(doc, 1, 0, value);
  createAnnotation(doc, 0, { subtype: ANNOT.TEXT, contents: value, rect });
}
const pages = () => {
  const doc = documentStore.getState().doc!;
  return Array.from({ length: doc.pageCount }, (_, i) => [
    extractPageText(doc, i).trim(),
    doc.pageInfo(i).rotation,
  ]);
};
const names = () => pages().map(([text]) => text);
const labels = () =>
  documentStore
    .getState()
    .doc!.allPageInfos()
    .map(({ label }) => label);
const bytesNow = () => documentStore.getState().file!.bytes;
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
  const other = await PdfDocument.open(
    withLabels(await numberedPages(2, true), ['X-1', 'X-2'], []),
  );
  fill(other, 'two');
  const inserted = other.save();
  other.dispose();
  for (const password of [undefined, 'secret']) {
    await open(password, (doc) => fill(doc, 'one'));
    const asked: string[] = [];
    for (let round = 0; round < 40; round++) {
      const count = documentStore.getState().pages.length;
      const all = Array.from({ length: count }, (_, i) => i);
      const some = all.filter(() => random(3));
      const order = [...all];
      for (let i = count - 1; i > 0; i--) {
        const j = random(i + 1);
        [order[i], order[j]] = [order[j]!, order[i]!];
      }
      const turns = 1 + random(3);
      const margins = { top: 1, right: 2, bottom: 3, left: 4 };
      const size = { width: 300 + random(9), height: 500 + random(9) };
      const at = random(count + 1);
      const guard = {};
      const one = [at % count];
      const kinds = [
        ['', [], undoDocumentOp],
        ['', [], undoDocumentOp],
        ['', [], redoDocumentOp],
        ['reorder', [order, !!password], () => pageActions.reorder(order)],
        ['rotate', [some, turns], () => pageActions.rotate(some, turns)],
        ['crop', [some, margins], () => pageActions.crop(some, margins)],
        ['crop', [some, null], () => pageActions.clearCrop(some)],
        ['pageSize', [size], () => pageActions.scaleToPaper(size)],
        ['flatten', [], () => formActions.flatten()],
        ['replace', [one, inserted, [1]], () => pageActions.replace(one, inserted, [1])],
        ...(count > 2 ? [['delete', [one], () => pageActions.delete(one)]] : []),
        ...(count > 9
          ? []
          : [
              ['duplicate', [one], () => pageActions.duplicate(one)],
              [
                'insert',
                [[{ type: 'pdf', name: 'b.pdf', bytes: inserted, indices: [1, 0] }], at],
                () =>
                  pageActions.insertFromFile(at, { name: 'b.pdf', bytes: inserted }, [1, 0], guard),
              ],
            ]),
      ] as ['' | OperationCall['name'], unknown[], () => Promise<boolean>][];
      const [name, args, ask] = kinds[random(kinds.length)]!;
      if (!name) {
        await ask();
        continue;
      }
      const why = `round ${round}: ${name}`;
      const before = bytesNow();
      const own = labels();
      if (name === 'duplicate') own.splice(at % count, 0, own[at % count]);
      if (name === 'insert') own.splice(at, 0, 'X-2', 'X-1');
      if (name === 'delete') own.splice(at % count, 1);
      if (name === 'replace') own[at % count] = 'X-2';
      const onPage = (await operate({ name, args, bytes: before, password })) as Uint8Array;
      expect(await ask(), why).toBe(true);
      expect(labels(), why).toEqual(name === 'reorder' ? order.map((i) => own[i]) : own);
      // two writes of a protected document never agree: each draws the ciphers' first blocks anew
      const [worker, page] = await Promise.all(
        [bytesNow(), onPage].map(async (bytes) =>
          password ? readable(bytes, password) : sameId(bytes),
        ),
      );
      expect(worker === page, why).toBe(true);
      if (bytesNow() !== before)
        expect(historyStore.getState().past.at(-1)!.bytes === before, why).toBe(true);
      asked.push(name);
    }
    expect(FakePdfiumWorker.ran.splice(0)).toEqual(asked);
    expect(new Set(asked).size).toBe(9);
  }
}, 120_000);

const RECT = { left: 20, bottom: 300, right: 120, top: 320 };
const NOTE: AnnotationSpec = { subtype: ANNOT.HIGHLIGHT, quads: [RECT], contents: 'one' };
const BOOKMARKS = [
  { title: 'Two', pageIndex: 1, children: [{ title: 'One', pageIndex: 0, y: 300, children: [] }] },
];
/** What is asked for, and the same done as the page does it. */
const SMALL_EDITS: [string, () => Promise<boolean>, (doc: PdfDocument) => unknown][] = [
  [
    'a highlight',
    () => annotationActions.create(2, NOTE),
    (doc) => createAnnotation(doc, 2, { author: '', ...NOTE }),
  ],
  [
    'new words',
    () => annotationActions.update(0, 0, { contents: 'other' }),
    (doc) => updateAnnotation(doc, 0, 0, { contents: 'other' }),
  ],
  ['a reply', () => annotationActions.reply(0, 0, 'yes'), (doc) => addReply(doc, 0, 0, 'yes', '')],
  ['a note deleted', () => annotationActions.remove(0, 0), (doc) => deleteAnnotation(doc, 0, 0)],
  [
    'marked text',
    () => protectActions.markText(1, [RECT]),
    (doc) => markTextRedaction(doc, 1, [RECT]),
  ],
  [
    'a marked area',
    () => protectActions.markArea(1, RECT),
    (doc) => markAreaRedaction(doc, 1, RECT),
  ],
  ['bookmarks', () => bookmarkActions.write(BOOKMARKS), (doc) => writeBookmarks(doc, BOOKMARKS)],
  ['no metadata', () => protectActions.removeMetadata(), (doc) => clearMetadata(doc)],
];

/** Annotations have a random name and the time. */
const sameMade = (bytes: string) =>
  bytes.replaceAll(/otp-[0-9a-f]{8}-[0-9a-f]{8}/g, 'otp').replaceAll(/D:\d{14}Z/g, 'D:');

it.each(['plain', 'protected', 'signed'])(
  'notes, marks, bookmarks and metadata of a %s document have the bytes of the same done on the page',
  async (kind) => {
    const password = kind === 'protected' ? 'secret' : undefined;
    await open(password, (doc) => fill(doc, 'one'));
    if (kind === 'signed') {
      const { id } = await createSelfSignedId({ name: 'Ann', password: 'x', days: 1 });
      const bytes = await signDocument(bytesNow(), { id, pageIndex: 0 });
      await documentStore.getState().openBytes({ name: 'signed.pdf', bytes });
    }
    for (const [name, ask, change] of SMALL_EDITS) {
      const before = bytesNow();
      const doc = await PdfDocument.open(before, password);
      change(doc);
      const onPage = saveDocument(doc);
      doc.dispose();
      FakePdfiumWorker.did = [];
      expect(await ask(), name).toBe(true);
      expect(FakePdfiumWorker.did, name).toEqual(['edit']);
      const [worker, page] = await Promise.all(
        [bytesNow(), onPage].map(async (bytes) =>
          sameMade(password ? await readable(bytes, password) : sameId(bytes)),
        ),
      );
      expect(worker === page, name).toBe(true);
      expect(historyStore.getState().past.at(-1)!.bytes === before, name).toBe(true);
      if (kind === 'signed' && name !== 'no metadata')
        expect(sameBytes(bytesNow().subarray(0, before.length), before), name).toBe(true);
      await undoDocumentOp();
    }
  },
  60_000,
);

it('a new annotation made in the worker is selected', async () => {
  await open();
  expect(await annotationActions.create(2, NOTE)).toBe(true);
  expect(FakePdfiumWorker.did).toEqual(['edit']);
  expect(annotationStore.getState().selected).toMatchObject({ pageIndex: 2, index: 0 });
});

it('a document protected in the worker opens with its password', async () => {
  await open();
  const options = { userPassword: 'a', ownerPassword: 'b', permissions: 4 };
  expect(await protectActions.protect(options)).toBe(true);
  expect(FakePdfiumWorker.did).toEqual(['edit']);
  expect(documentStore.getState().password).toBe('a');
  await expect(PdfDocument.open(bytesNow())).rejects.toMatchObject({ code: 'NEEDS_PASSWORD' });
  expect(names()[0]).toBe('P01');
});

it('a note that the worker has no memory for is made on the page', async () => {
  await open();
  FakePdfiumWorker.hold = () => {
    throw new PdfError('OUT_OF_MEMORY', 'full');
  };
  expect(await annotationActions.create(2, NOTE)).toBe(true);
  expect([FakePdfiumWorker.ran, FakePdfiumWorker.did]).toEqual([['edit'], []]);
  expect([steps(), uiStore.getState().errorDialog]).toEqual([1, null]);
});

it('text that needs a font is left to the page, as a worker has none', async () => {
  await open();
  const spec = { subtype: ANNOT.FREETEXT, rect: RECT, fontSize: 12, contents: '\u6c49' } as const;
  const call = { name: 'edit', bytes: bytesNow(), password: undefined } as const;
  vi.stubGlobal('document', undefined);
  await expect(
    operate({ ...call, args: ['annotate', [{ pageIndex: 0, spec }]] }),
  ).rejects.toMatchObject({
    code: 'UNSUPPORTED',
  });
});

it('an operation in the worker is one step, and what is asked for meanwhile waits or is refused', async () => {
  await open();
  const op = await begin(() => pageActions.reverse());
  expect(uiStore.getState()).toMatchObject({
    busy: 'reorder: now page 5, 4, 3, 2, 1',
    inert: true,
  });
  expect(await pageActions.rotate([0], 1)).toBe(false);
  expect(names()[0]).toBe('P01');
  op.start();
  expect(await op.done).toBe(true);
  expect(names()).toEqual(BACK);
  expect(steps()).toBe(1);
  expect(await undoDocumentOp()).toBe(true);
  expect(names()[0]).toBe('P01');
});

it('an assistant asks its gate after the worker is done, and its write goes through the one step', async () => {
  await open();
  let stopped = false;
  const commit = vi.fn((write: () => void) => write());
  const guard = {
    run: 'ai',
    commit,
    assertCurrent: () => {
      if (stopped) throw new DocumentOpCancelled();
    },
  };
  const { rev } = pdfEdits;
  const op = await begin(() => pageActions.rotate([0], 1, guard));
  stopped = true;
  op.start();
  expect(await op.done).toBe(false);
  expect([steps(), commit.mock.calls.length, pdfEdits.rev]).toEqual([0, 0, rev]);
  stopped = false;
  expect(await pageActions.rotate([0], 1, guard)).toBe(true);
  expect([steps(), commit.mock.calls.length, pdfEdits.rev]).toEqual([1, 1, rev + 1]);
  expect(historyStore.getState().past[0]).toMatchObject({ label: 'rotate: page 1', run: 'ai' });
  expect(FakePdfiumWorker.ran).toEqual(['rotate', 'rotate']);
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

it('a large file inserted into a small document goes to the worker', async () => {
  await open();
  const large = bytesNow();
  await documentStore.getState().openBytes({ name: 'small.pdf', bytes: await numberedPages(1) });
  expect(await pageActions.insertFromFile(1, { name: 'large.pdf', bytes: large }, [4])).toBe(true);
  expect(names()).toEqual(['P01', 'P05']);
  expect(labels()).toEqual(['1', 'A-1']);
  expect(FakePdfiumWorker.ran).toEqual(['insert']);
  expect(await pageActions.rotate([0], 1)).toBe(true);
});

const opened: OpenedFile[] = [];
const tools = {
  nup: () => pageActions.nup({ perSheet: 2, direction: 'horizontal', separator: true }),
  splitGrid: () => pageActions.splitGrid(4),
};
async function openForTools(password?: string) {
  opened.length = 0;
  setPlatform({
    openNew: (file) => opened.push(file) > 0,
    openFiles: async () => [],
    saveAs: async () => ({ ok: true }),
    openExternal: async () => {},
  });
  await initI18n();
  await open(password, (doc) => fill(doc, 'one'));
}

it.each([
  ['nup', undefined],
  ['nup', 'secret'],
  ['splitGrid', undefined],
  ['splitGrid', 'secret'],
] as const)(
  '%s in the worker opens the bytes of the page (password: %s)',
  async (name, password) => {
    await openForTools(password);
    const args = name === 'nup' ? [{ perSheet: 2, direction: 'horizontal', separator: true }] : [4];
    const onPage = await operate({ name, args, bytes: bytesNow(), password });
    expect(await tools[name]()).toBe(true);
    expect(FakePdfiumWorker.ran).toEqual([name]);
    expect(sameId(opened[0]!.bytes) === sameId(onPage)).toBe(true);
    expect(steps()).toBe(0);
  },
);

it.each([undefined, 'secret'])(
  'Extract and Split in the worker save the files of the page (password: %s)',
  async (password) => {
    await openForTools(password);
    const saved: Uint8Array[] = [];
    setPlatform({
      ...getPlatform(),
      saveAs: async (_name, bytes) => ({ ok: saved.push(bytes) > 0 }),
    });
    const onPage = (range: number[]) =>
      operate({ name: 'extract', args: [[range]], bytes: bytesNow(), password });
    expect(await pageActions.extract([1, 0])).toBe(true);
    expect(await pageActions.split({ every: 2 })).toBe(true);
    expect(FakePdfiumWorker.ran).toEqual(['extract', 'extract']);
    expect(sameId(saved[0]!) === sameId(await onPage([1, 0]))).toBe(true);
    const files = unzipSync(saved[1]!);
    expect(Object.keys(files)).toEqual(['large-1-2.pdf', 'large-3-4.pdf', 'large-5-5.pdf']);
    expect(sameId(files['large-3-4.pdf']!) === sameId(await onPage([2, 3]))).toBe(true);
    const doc = await PdfDocument.open(files['large-3-4.pdf']!);
    expect(doc.allPageInfos().map(({ label }) => label)).toEqual(['1', '2']);
    doc.dispose();
  },
);

it('Split saves a file of each range, of two equal ones too', async () => {
  await openForTools();
  const saveAs = vi.fn(async (_name: string, _bytes: Uint8Array) => ({ ok: true }));
  setPlatform({ ...getPlatform(), saveAs });
  expect(await pageActions.split({ ranges: [[0, 1, 2], [0, 2], [3], [3]] })).toBe(true);
  const files = Object.entries(unzipSync(saveAs.mock.calls[0]![1]));
  const counts = files.map(async ([name, bytes]) => {
    const doc = await PdfDocument.open(bytes);
    const { pageCount } = doc;
    doc.dispose();
    return [name, pageCount];
  });
  expect(await Promise.all(counts)).toEqual([
    ['large-1-3.pdf', 3],
    ['large-1-3-2.pdf', 2],
    ['large-4-4.pdf', 1],
    ['large-4-4-2.pdf', 1],
  ]);
});

it("the assistant's N-up runs in the worker under the overlay, and Stop ends it at once", async () => {
  await openForTools();
  const options = { perSheet: 2, direction: 'horizontal', separator: true } as const;
  const stop = new AbortController();
  const ask = () => preparePdfOutput({ kind: 'nup', options }, () => {}, stop.signal);
  const onPage = await operate({ name: 'nup', args: [options], bytes: bytesNow(), password: '' });
  expect(sameId((await ask()).bytes) === sameId(onPage)).toBe(true);
  FakePdfiumWorker.hold = (start) => starts.push(start);
  const stopped = expect(ask()).rejects.toThrow();
  await vi.waitFor(() => expect(starts).toHaveLength(1));
  expect(uiStore.getState().busy).toBe('nup');
  stop.abort();
  await stopped;
  expect(uiStore.getState().busy).toBeNull();
  expect(FakePdfiumWorker.ran).toEqual(['nup', 'nup']);
});

it.each(['nup', 'splitGrid'] as const)(
  '%s has five minutes, then ends with a message and is not begun again; a cancelled one ends at once',
  async (name) => {
    await openForTools();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    FakePdfiumWorker.hold = (start) => starts.push(start);
    let through = false;
    const late = tools[name]().finally(() => (through = true));
    while (!FakePdfiumWorker.ran.length) await new Promise((next) => setImmediate(next));
    await vi.advanceTimersByTimeAsync(299_000);
    expect(through).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await late).toBe(false);
    vi.useRealTimers();
    expect(uiStore.getState()).toMatchObject({
      busy: null,
      errorDialog: { message: t('dialogs.error.unexpected') },
    });
    uiStore.setState({ errorDialog: null });
    starts = [];

    const cancelled = await begin(tools[name]);
    const { last } = FakePdfiumWorker;
    uiStore.getState().busyCancel!();
    expect(await cancelled.done).toBe(false);
    expect(last!.stopped).toBe(true);
    expect(uiStore.getState()).toMatchObject({ busy: null, errorDialog: null });
    expect(opened).toEqual([]);

    // another worker is there for the next
    expect(await pageActions.reverse()).toBe(true);
    expect(await tools[name]()).toBe(true);
    expect(FakePdfiumWorker.ran).toEqual([name, name, 'reorder', name]);
  },
);

it.each([
  ['nup', tools.nup],
  ['rotate', () => pageActions.rotate([0], 1)],
] as const)(
  'an operation short of memory in the worker says so and is not begun again (%s)',
  async (name, ask) => {
    await openForTools();
    const before = bytesNow();
    FakePdfiumWorker.hold = () => {
      throw new PdfError('OUT_OF_MEMORY', 'full');
    };
    expect(await ask()).toBe(false);
    expect(FakePdfiumWorker.ran).toEqual([name]);
    expect(uiStore.getState().errorDialog!.message).toBe(t('dialogs.error.tooLarge'));
    expect(opened).toEqual([]);
    expect(bytesNow()).toBe(before);
  },
);

it.each(['nup', 'splitGrid'] as const)(
  '%s ends with a message when its worker dies, and has a new one the next time, also after another operation lost one',
  async (name) => {
    await openForTools();
    const op = await begin(tools[name]);
    FakePdfiumWorker.last!.fail();
    expect(await op.done).toBe(false);
    expect(uiStore.getState().errorDialog!.message).toBe(t('dialogs.error.unexpected'));
    expect(opened).toEqual([]);
    const other = await begin(() => pageActions.reverse());
    FakePdfiumWorker.last!.fail();
    expect(await other.done).toBe(true);
    expect(await tools[name]()).toBe(true);
    expect(opened).toHaveLength(1);
    expect(FakePdfiumWorker.ran).toEqual([name, 'reorder', name]);
  },
);

it.each([
  ['nup', tools.nup, false],
  ['reorder', () => pageActions.reverse(), true],
] as const)(
  'a worker that could not load the code of the operations is replaced for the next one (%s)',
  async (name, ask, onPage) => {
    await openForTools();
    let offline: FakePdfiumWorker | null = null;
    FakePdfiumWorker.hold = (start) => {
      offline ??= FakePdfiumWorker.last;
      if (FakePdfiumWorker.last !== offline) return start();
      throw new Error('Failed to fetch dynamically imported module: /assets/operations-a.js');
    };
    expect(await ask()).toBe(onPage);
    expect(offline!.stopped).toBe(true);
    expect(await ask()).toBe(true);
    expect(FakePdfiumWorker.ran).toEqual([name, name]);
    expect(FakePdfiumWorker.last!.stopped).toBe(false);
  },
);

it('a worker that dies in N-up as the document changes is replaced, so later operations have one', async () => {
  await openForTools();
  const op = await begin(tools.nup);
  const lost = FakePdfiumWorker.last!;
  await documentStore.getState().replaceBytes(bytesNow().slice());
  lost.fail();
  expect(await op.done).toBe(false);
  expect(FakePdfiumWorker.last).not.toBe(lost);
  expect(await pageActions.reverse()).toBe(true);
  expect(names()).toEqual(BACK);
  expect(FakePdfiumWorker.ran).toEqual(['nup', 'reorder']);
});

it.each(['is refused', 'fails before its script runs'] as const)(
  'N-up is done on the page where a worker %s',
  async (how) => {
    await openForTools();
    vi.stubGlobal('Worker', function () {
      if (how === 'is refused') throw new Error('none');
      const worker = { onerror: (_: unknown) => {}, postMessage() {}, terminate() {} };
      setTimeout(() => worker.onerror({ preventDefault() {}, message: 'not found' }));
      return worker;
    });
    expect(await tools.nup()).toBe(true);
    expect(opened).toHaveLength(1);
    expect(FakePdfiumWorker.ran).toEqual([]);
  },
);

it.each(['dies', 'gives no answer for a minute'] as const)(
  'a worker that %s leaves the operation to the page, and the next file has one again',
  async (how) => {
    await open();
    if (how !== 'dies') vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    FakePdfiumWorker.hold = (start) => starts.push(start);
    let through = false;
    const done = pageActions.reverse().finally(() => (through = true));
    while (!FakePdfiumWorker.ran.length) await new Promise((next) => setImmediate(next));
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
