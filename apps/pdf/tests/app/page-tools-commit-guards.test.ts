// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { rotatePages } from '@/engine/pdfium/pages';
import { pageActions } from '@/app/document/pageActions';
import { DocumentOpCancelled, runBytesOp, runDocumentOp } from '@/app/document/runDocumentOp';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { uiStore } from '@/app/stores/uiStore';

afterEach(() => {
  vi.restoreAllMocks();
  documentStore.getState().close();
  uiStore.getState().setBusy(null);
  uiStore.getState().closeDialog();
});

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

for (const mode of ['document', 'bytes'] as const) {
  for (const phase of ['mutation', 'reopen'] as const) {
    it.each(['cancel', 'permission', 'document'] as const)(
      `PDF page operations cancel after mutation or output reopen without changing source bytes or history (${mode} ${phase}, %s)`,
      async (reason) => {
        const bytes = await makeFixture('two-pages');
        const other = await makeFixture('text');
        await documentStore.getState().openBytes({ name: 'source.pdf', bytes });
        expect(await pageActions.rotate([0], 1)).toBe(true);
        const before = documentStore.getState();
        const history = [...historyStore.getState().past];
        const ready = deferred();
        const resume = deferred();
        const abort = new AbortController();
        let allowed = true;
        const assertCurrent = () => {
          if (abort.signal.aborted || !allowed) throw new DocumentOpCancelled();
        };
        let candidate: PdfDocument | undefined;
        if (phase === 'reopen') {
          const open = PdfDocument.open;
          let calls = 0;
          vi.spyOn(PdfDocument, 'open').mockImplementation(async (...args) => {
            const doc = await open(...args);
            if (++calls === (mode === 'document' ? 2 : 1)) {
              candidate = doc;
              ready.resolve();
              await resume.promise;
            }
            return doc;
          });
        }
        const pauseMutation = async () => {
          if (phase !== 'mutation') return;
          ready.resolve();
          await resume.promise;
        };
        const operation =
          mode === 'document'
            ? runDocumentOp(
                'guarded',
                async (doc) => {
                  rotatePages(doc, [0], 1);
                  await pauseMutation();
                },
                { assertCurrent },
              )
            : runBytesOp(
                'guarded',
                async () => {
                  await pauseMutation();
                  return bytes;
                },
                { assertCurrent },
              );
        await ready.promise;
        if (reason === 'cancel') abort.abort();
        if (reason === 'permission') allowed = false;
        if (reason === 'document')
          await documentStore.getState().openBytes({ name: 'replacement.pdf', bytes: other });
        const expected = documentStore.getState();
        resume.resolve();
        expect(await operation).toBe(false);
        const after = documentStore.getState();
        expect(after.doc).toBe(expected.doc);
        expect(after.file).toBe(expected.file);
        expect(after.file!.bytes).toEqual(reason === 'document' ? other : before.file!.bytes);
        expect(after.dirty).toBe(expected.dirty);
        expect(historyStore.getState().past).toEqual(reason === 'document' ? [] : history);
        expect(uiStore.getState().dialog).toBeNull();
        if (candidate) expect(candidate.isDisposed).toBe(true);
      },
    );
  }
}
