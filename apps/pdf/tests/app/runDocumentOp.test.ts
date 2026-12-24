// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, beforeAll, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { viewStore } from '@/app/stores/viewStore';
import { pageActions } from '@/app/document/pageActions';
import {
  readDocument,
  redoDocumentOp,
  runBytesOp,
  undoDocumentOp,
  runDocumentOp,
} from '@/app/document/runDocumentOp';
import { uiStore } from '@/app/stores/uiStore';
import { PdfError } from '@/engine/errors';
import { en } from '@/locales/en';
import { initI18n } from '@/app/i18n.svelte';
import { createField, FIELD, readFields } from '@/engine/pdfium/forms';

describe('document operations pipeline', () => {
  beforeAll(async () => {
    await initI18n();
    await documentStore
      .getState()
      .openBytes({ name: 'two.pdf', bytes: await makeFixture('two-pages') });
  });

  it.each(['mutation', 'serialization'])(
    'preserves the open document and history when %s fails',
    async (stage) => {
      const state = documentStore.getState();
      const original = state.doc!;
      const count = readFields(original, 0).length;
      const historyLength = historyStore.getState().past.length;
      const ok = await runDocumentOp(
        'field',
        (doc) => {
          createField(doc, 0, {
            type: FIELD.TEXTFIELD,
            name: 'Should not survive',
            rect: { left: 10, bottom: 10, right: 100, top: 30 },
          });
          if (stage === 'mutation') throw new Error('Injected mutation failure');
        },
        stage === 'serialization'
          ? {
              save: () => {
                throw new Error('Injected serialization failure');
              },
            }
          : {},
      );
      expect(ok).toBe(false);
      expect(documentStore.getState().doc).toBe(original);
      expect(readFields(original, 0)).toHaveLength(count);
      expect(historyStore.getState().past).toHaveLength(historyLength);
    },
  );

  it('rotates through the pipeline with undo/redo', async () => {
    expect(await pageActions.rotate([0], 1)).toBe(true);
    const st = documentStore.getState();
    expect(st.pages[0]!.rotation).toBe(1);
    expect(st.dirty).toBe(true);
    expect(historyStore.getState().past).toHaveLength(1);
    expect(await undoDocumentOp()).toBe(true);
    expect(documentStore.getState().pages[0]!.rotation).toBe(0);
    expect(await redoDocumentOp()).toBe(true);
    expect(documentStore.getState().pages[0]!.rotation).toBe(1);
  });

  it('reorders, inserts and deletes', async () => {
    await documentStore
      .getState()
      .openBytes({ name: 'two.pdf', bytes: await makeFixture('two-pages') });
    viewStore.getState().setSelectedPages([1]);
    expect(await pageActions.moveTo([1], 0)).toBe(true);
    let st = documentStore.getState();
    expect(Math.round(st.pages[0]!.width)).toBe(842);
    expect(viewStore.getState().selectedPages).toEqual([]);
    expect(await pageActions.insertBlank(1, 2, { width: 300, height: 300 })).toBe(true);
    st = documentStore.getState();
    expect(st.pages.map((p) => Math.round(p.width))).toEqual([842, 300, 300, 595]);
    expect(await pageActions.delete([1, 2])).toBe(true);
    expect(documentStore.getState().pages.map((p) => Math.round(p.width))).toEqual([842, 595]);
    expect(await pageActions.duplicate([0])).toBe(true);
    expect(documentStore.getState().pages.map((p) => Math.round(p.width))).toEqual([842, 842, 595]);
  });

  it('PDF document operations never run under another busy overlay or clear it', async () => {
    const history = historyStore.getState().past.length;
    for (const busy of ['nup', 'print']) {
      uiStore.getState().setBusy(busy);
      expect(await runDocumentOp('rotate', () => {})).toBe(false);
      expect(await runBytesOp('reorder', async (bytes) => bytes.slice())).toBe(false);
      expect(uiStore.getState().busy).toBe(busy);
    }
    uiStore.getState().setBusy('textFonts');
    expect(await pageActions.rotate([0], 1)).toBe(true);
    uiStore.getState().setBusy(null);
    expect(historyStore.getState().past).toHaveLength(history + 1);
  });

  it('a deleted page takes its form values out of the file, and Undo brings them back', async () => {
    await documentStore
      .getState()
      .openBytes({ name: 'two.pdf', bytes: await makeFixture('two-pages') });
    await runDocumentOp('field', (doc) => {
      createField(doc, 1, {
        type: FIELD.TEXTFIELD,
        name: 'Salary',
        value: 'SECRET-5000',
        rect: { left: 10, bottom: 10, right: 100, top: 30 },
      });
    });
    const holds = () =>
      Buffer.from(documentStore.getState().file!.bytes).includes('SECRET-5000', 0, 'latin1');
    expect(holds()).toBe(true);
    expect(await pageActions.delete([1])).toBe(true);
    expect(holds()).toBe(false);
    expect(await undoDocumentOp()).toBe(true);
    expect(holds()).toBe(true);
    expect(readFields(documentStore.getState().doc!, 1)[0]!.value).toBe('SECRET-5000');
  });

  it('PDF document reads never run under another busy overlay or clear it', async () => {
    for (const busy of ['nup', 'print', 'toOffice']) {
      uiStore.getState().setBusy(busy);
      const read = vi.fn(() => 1);
      expect(await readDocument('toImages', read)).toBeNull();
      expect(read).not.toHaveBeenCalled();
      expect(uiStore.getState().busy).toBe(busy);
    }
    uiStore.getState().setBusy(null);
    expect(await readDocument('toImages', () => 1)).toBe(1);
  });

  it('PDF operation failures show a translated message, never the engine text', async () => {
    uiStore.setState({ errorDialog: null });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(
      await runDocumentOp('rotate', () => {
        throw new PdfError('INTERNAL', 'FPDF_ImportPagesByIndex failed');
      }),
    ).toBe(false);
    expect(uiStore.getState().errorDialog?.message).toBe(en['dialogs.error.unexpected']);
    quiet.mockRestore();
  });
});
