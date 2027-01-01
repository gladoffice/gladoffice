// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import type { PageInfo, PdfDocument } from '@/engine/pdfium/document';
import { PdfDocument as Document } from '@/engine/pdfium/document';
import { PdfError } from '@/engine/errors';
import { openFile } from '@/app/hooks/fileActions';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';

const info = { width: 100, height: 100, rotation: 0 };
function candidate(pageCount = 1) {
  return {
    dispose: vi.fn(),
    pageCount,
    pageInfo: vi.fn(() => info),
    allPageInfos: vi.fn(() => Array(pageCount).fill(info)),
  } as unknown as PdfDocument;
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
const file = (name: string) => ({ name, bytes: new Uint8Array([1]) });
afterEach(() => {
  documentStore.getState().close();
  vi.restoreAllMocks();
});

it('source generation starts at open intent and survives replacement and Save As', async () => {
  const before = documentStore.getState().sourceGeneration;
  const first = deferred<PdfDocument>();
  vi.spyOn(Document, 'open').mockReturnValueOnce(first.promise).mockResolvedValueOnce(candidate());
  const pending = documentStore.getState().openBytes(file('one.pdf'));
  expect(documentStore.getState().sourceGeneration).toBe(before + 1);
  first.resolve(candidate());
  await pending;
  const generation = documentStore.getState().sourceGeneration;
  await documentStore.getState().replaceBytes(new Uint8Array([2]));
  documentStore.getState().setFile(file('saved-as.pdf'));
  expect(documentStore.getState().sourceGeneration).toBe(generation);
  documentStore.getState().close();
  expect(documentStore.getState().sourceGeneration).toBe(generation + 1);
});

it('the page sizes of a long document are read a part at a time', async () => {
  let inOneTask = 0;
  let most = 0;
  const long = candidate(1000);
  vi.mocked(long.pageInfo).mockImplementation(() => {
    if (!inOneTask++) setTimeout(() => (inOneTask = 0));
    most = Math.max(most, inOneTask);
    return info as PageInfo;
  });
  vi.stubGlobal('scheduler', { yield: () => new Promise((done) => setTimeout(done)) });
  vi.spyOn(Document, 'open').mockResolvedValueOnce(long);
  await documentStore.getState().openBytes(file('long.pdf'));
  vi.unstubAllGlobals();
  expect(documentStore.getState().doc).toBe(long);
  expect(documentStore.getState().pages).toHaveLength(1000);
  expect(most).toBe(100);
  expect(long.allPageInfos).not.toHaveBeenCalled();
});

it.each(['close', 'cancelOpen'] as const)(
  '%s stops an open between two parts of its pages',
  async (stop) => {
    const long = candidate(1000);
    vi.spyOn(Document, 'open').mockResolvedValueOnce(long);
    vi.stubGlobal('scheduler', {
      yield: async () => {
        if (documentStore.getState().loading) documentStore.getState()[stop]();
      },
    });
    await documentStore.getState().openBytes(file('long.pdf'));
    vi.unstubAllGlobals();
    expect(long.pageInfo).toHaveBeenCalledTimes(100);
    expect(long.dispose).toHaveBeenCalledOnce();
    expect(documentStore.getState()).toMatchObject({ doc: null, loading: false });
  },
);

it('a wrong password given while the right one is opening asks again', async () => {
  const slow = deferred<PdfDocument>();
  vi.spyOn(Document, 'open')
    .mockReturnValueOnce(slow.promise)
    .mockRejectedValueOnce(new PdfError('WRONG_PASSWORD', 'wrong'));
  const locked = file('locked.pdf');
  const older = openFile(locked, 'right');
  await openFile(locked, 'wrong');
  slow.resolve(candidate());
  await older;
  expect(uiStore.getState().passwordPrompt).toEqual({ file: locked, wrong: true });
  uiStore.setState({ passwordPrompt: null });
});

it('late opens dispose their candidate without replacing a newer source', async () => {
  const first = deferred<PdfDocument>(),
    second = deferred<PdfDocument>();
  vi.spyOn(Document, 'open').mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const a = documentStore.getState().openBytes(file('one.pdf'));
  const b = documentStore.getState().openBytes(file('two.pdf'));
  const newer = candidate(),
    older = candidate();
  second.resolve(newer);
  await b;
  first.resolve(older);
  await a;
  expect(documentStore.getState().doc).toBe(newer);
  expect(documentStore.getState().file?.name).toBe('two.pdf');
  expect(older.dispose).toHaveBeenCalledOnce();
  expect(newer.dispose).not.toHaveBeenCalled();
});

it('late open failures do not clear a newer request loading state', async () => {
  const first = deferred<PdfDocument>(),
    second = deferred<PdfDocument>();
  vi.spyOn(Document, 'open').mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const a = documentStore.getState().openBytes(file('one.pdf'));
  const b = documentStore.getState().openBytes(file('two.pdf'));
  first.reject(new Error('old request failed'));
  await a;
  expect(documentStore.getState().loading).toBe(true);
  second.resolve(candidate());
  await b;
});

it('closing prevents late open and replacement results from resurrecting a source', async () => {
  const open = deferred<PdfDocument>();
  vi.spyOn(Document, 'open').mockReturnValueOnce(open.promise);
  const request = documentStore.getState().openBytes(file('one.pdf'));
  documentStore.getState().close();
  const stale = candidate();
  open.resolve(stale);
  await request;
  expect(documentStore.getState().doc).toBeNull();
  expect(stale.dispose).toHaveBeenCalledOnce();
  const replacement = deferred<PdfDocument>();
  vi.mocked(Document.open)
    .mockResolvedValueOnce(candidate())
    .mockReturnValueOnce(replacement.promise);
  await documentStore.getState().openBytes(file('again.pdf'));
  const replace = documentStore.getState().replaceBytes(new Uint8Array([2]));
  documentStore.getState().close();
  const staleReplacement = candidate();
  replacement.resolve(staleReplacement);
  await replace;
  expect(staleReplacement.dispose).toHaveBeenCalledOnce();
  expect(documentStore.getState().doc).toBeNull();
  expect(documentStore.getState().loading).toBe(false);
});

it('a newer open intent invalidates a replacement even while the old document is displayed', async () => {
  const replacement = deferred<PdfDocument>(),
    opened = deferred<PdfDocument>();
  vi.spyOn(Document, 'open')
    .mockResolvedValueOnce(candidate())
    .mockReturnValueOnce(replacement.promise)
    .mockReturnValueOnce(opened.promise);
  await documentStore.getState().openBytes(file('one.pdf'));
  const replace = documentStore.getState().replaceBytes(new Uint8Array([2]));
  const opening = documentStore.getState().openBytes(file('two.pdf'));
  const stale = candidate();
  replacement.resolve(stale);
  await replace;
  expect(stale.dispose).toHaveBeenCalledOnce();
  expect(documentStore.getState().file?.name).toBe('one.pdf');
  expect(documentStore.getState().loading).toBe(true);
  opened.resolve(candidate());
  await opening;
});

it('replacement checks the operation assertion after reopening and returns the exact installed document', async () => {
  const original = candidate(),
    next = candidate();
  vi.spyOn(Document, 'open').mockResolvedValueOnce(original).mockResolvedValueOnce(next);
  await documentStore.getState().openBytes(file('one.pdf'));
  const assertCurrent = vi.fn(() => {
    expect(documentStore.getState().doc).toBe(original);
  });
  expect(
    await documentStore.getState().replaceBytes(new Uint8Array([2]), undefined, assertCurrent),
  ).toBe(next);
  expect(assertCurrent).toHaveBeenCalledOnce();
  expect(original.dispose).toHaveBeenCalledOnce();
});

it('failed replacement assertions dispose candidates and preserve the live source', async () => {
  const original = candidate(),
    next = candidate();
  vi.spyOn(Document, 'open').mockResolvedValueOnce(original).mockResolvedValueOnce(next);
  await documentStore.getState().openBytes(file('one.pdf'));
  await expect(
    documentStore.getState().replaceBytes(new Uint8Array([2]), undefined, () => {
      throw new Error('permission revoked');
    }),
  ).rejects.toThrow('permission revoked');
  expect(next.dispose).toHaveBeenCalledOnce();
  expect(original.dispose).not.toHaveBeenCalled();
  expect(documentStore.getState().doc).toBe(original);
});

it.each(['open', 'replace'] as const)(
  'failed %s page inspection disposes only the candidate',
  async (operation) => {
    const original = candidate(),
      broken = candidate();
    for (const read of ['pageInfo', 'allPageInfos'] as const)
      vi.spyOn(broken, read).mockImplementation(() => {
        throw new Error('invalid pages');
      });
    vi.spyOn(Document, 'open').mockResolvedValueOnce(original).mockResolvedValueOnce(broken);
    await documentStore.getState().openBytes(file('one.pdf'));
    await expect(
      operation === 'open'
        ? documentStore.getState().openBytes(file('broken.pdf'))
        : documentStore.getState().replaceBytes(new Uint8Array([2])),
    ).rejects.toThrow('invalid pages');
    expect(broken.dispose).toHaveBeenCalledOnce();
    expect(original.dispose).not.toHaveBeenCalled();
    expect(documentStore.getState().doc).toBe(original);
    expect(documentStore.getState().file?.name).toBe('one.pdf');
  },
);

it('a replacement finishing after Save As preserves the new file identity', async () => {
  const next = deferred<PdfDocument>();
  vi.spyOn(Document, 'open').mockResolvedValueOnce(candidate()).mockReturnValueOnce(next.promise);
  await documentStore.getState().openBytes(file('original.pdf'));
  const bytes = new Uint8Array([2]);
  const replacement = documentStore.getState().replaceBytes(bytes);
  documentStore.getState().setFile(file('saved-as.pdf'));
  next.resolve(candidate());
  await replacement;
  expect(documentStore.getState().file?.name).toBe('saved-as.pdf');
  expect(documentStore.getState().file?.bytes).toBe(bytes);
});
