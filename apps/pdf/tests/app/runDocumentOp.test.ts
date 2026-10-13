import { describe, expect, it, beforeAll, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { useViewStore } from '@/app/stores/viewStore';
import { pageActions } from '@/app/document/pageActions';
import {
  readDocument,
  redoDocumentOp,
  runBytesOp,
  undoDocumentOp,
  runDocumentOp,
} from '@/app/document/runDocumentOp';
import { useUiStore } from '@/app/stores/uiStore';
import { PdfError } from '@/engine/errors';
import en from '@/locales/en.json';
import { initI18n } from '@/app/i18n';
import { createField, FIELD, readFields } from '@/engine/pdfium/forms';

describe('document operations pipeline', () => {
  beforeAll(async () => {
    await initI18n();
    await useDocumentStore
      .getState()
      .openBytes({ name: 'two.pdf', bytes: await makeFixture('two-pages') });
  });

  it.each(['mutation', 'serialization'])(
    'preserves the open document and history when %s fails',
    async (stage) => {
      const state = useDocumentStore.getState();
      const original = state.doc!;
      const count = readFields(original, 0).length;
      const historyLength = useHistoryStore.getState().past.length;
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
      expect(useDocumentStore.getState().doc).toBe(original);
      expect(readFields(original, 0)).toHaveLength(count);
      expect(useHistoryStore.getState().past).toHaveLength(historyLength);
    },
  );

  it('rotates through the pipeline with undo/redo', async () => {
    expect(await pageActions.rotate([0], 1)).toBe(true);
    const st = useDocumentStore.getState();
    expect(st.pages[0]!.rotation).toBe(1);
    expect(st.dirty).toBe(true);
    expect(useHistoryStore.getState().past).toHaveLength(1);
    expect(await undoDocumentOp()).toBe(true);
    expect(useDocumentStore.getState().pages[0]!.rotation).toBe(0);
    expect(await redoDocumentOp()).toBe(true);
    expect(useDocumentStore.getState().pages[0]!.rotation).toBe(1);
  });

  it('reorders, inserts and deletes', async () => {
    await useDocumentStore
      .getState()
      .openBytes({ name: 'two.pdf', bytes: await makeFixture('two-pages') });
    useViewStore.getState().setSelectedPages([1]);
    expect(await pageActions.moveTo([1], 0)).toBe(true);
    let st = useDocumentStore.getState();
    expect(Math.round(st.pages[0]!.width)).toBe(842);
    expect(useViewStore.getState().selectedPages).toEqual([]);
    expect(await pageActions.insertBlank(1, 2, { width: 300, height: 300 })).toBe(true);
    st = useDocumentStore.getState();
    expect(st.pages.map((p) => Math.round(p.width))).toEqual([842, 300, 300, 595]);
    expect(await pageActions.delete([1, 2])).toBe(true);
    expect(useDocumentStore.getState().pages.map((p) => Math.round(p.width))).toEqual([842, 595]);
    expect(await pageActions.duplicate([0])).toBe(true);
    expect(useDocumentStore.getState().pages.map((p) => Math.round(p.width))).toEqual([
      842, 842, 595,
    ]);
  });

  it('PDF document operations never run under another busy overlay or clear it', async () => {
    const history = useHistoryStore.getState().past.length;
    for (const busy of ['nup', 'print']) {
      useUiStore.getState().setBusy(busy);
      expect(await runDocumentOp('rotate', () => {})).toBe(false);
      expect(await runBytesOp('reorder', async (bytes) => bytes.slice())).toBe(false);
      expect(useUiStore.getState().busy).toBe(busy);
    }
    useUiStore.getState().setBusy('textFonts');
    expect(await pageActions.rotate([0], 1)).toBe(true);
    useUiStore.getState().setBusy(null);
    expect(useHistoryStore.getState().past).toHaveLength(history + 1);
  });

  it('PDF document reads never run under another busy overlay or clear it', async () => {
    for (const busy of ['nup', 'print', 'toOffice']) {
      useUiStore.getState().setBusy(busy);
      const read = vi.fn(() => 1);
      expect(await readDocument('toImages', read)).toBeNull();
      expect(read).not.toHaveBeenCalled();
      expect(useUiStore.getState().busy).toBe(busy);
    }
    useUiStore.getState().setBusy(null);
    expect(await readDocument('toImages', () => 1)).toBe(1);
  });

  it('PDF operation failures show a translated message, never the engine text', async () => {
    useUiStore.setState({ errorDialog: null });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(
      await runDocumentOp('rotate', () => {
        throw new PdfError('INTERNAL', 'FPDF_ImportPagesByIndex failed');
      }),
    ).toBe(false);
    expect(useUiStore.getState().errorDialog?.message).toBe(en.dialogs.error.unexpected);
    quiet.mockRestore();
  });
});
