import { describe, expect, it, beforeAll } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { useViewStore } from '@/app/stores/viewStore';
import { pageActions } from '@/app/document/pageActions';
import { redoDocumentOp, undoDocumentOp } from '@/app/document/runDocumentOp';

describe('document operations pipeline', () => {
  beforeAll(async () => {
    await useDocumentStore.getState().openBytes({ name: 'two.pdf', bytes: await makeFixture('two-pages') });
  });

  it('rotates through the pipeline with undo/redo', async () => {
    expect(await pageActions.rotate([0], 1)).toBe(true);
    let st = useDocumentStore.getState();
    expect(st.pages[0]!.rotation).toBe(1);
    expect(st.dirty).toBe(true);
    expect(useHistoryStore.getState().past).toHaveLength(1);
    expect(await undoDocumentOp()).toBe(true);
    expect(useDocumentStore.getState().pages[0]!.rotation).toBe(0);
    expect(await redoDocumentOp()).toBe(true);
    expect(useDocumentStore.getState().pages[0]!.rotation).toBe(1);
  });

  it('reorders, inserts and deletes', async () => {
    await useDocumentStore.getState().openBytes({ name: 'two.pdf', bytes: await makeFixture('two-pages') });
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
    expect(useDocumentStore.getState().pages.map((p) => Math.round(p.width))).toEqual([842, 842, 595]);
  });
});
