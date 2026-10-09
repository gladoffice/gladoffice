import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import {
  currentDocumentBytes,
  editorStore,
  enterEditMode,
  exitEditMode,
  isEditorAttached,
} from '@/app/editor/editorSession';
import { readPage } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';

const ORIGINAL = new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf'));

describe('editor session', () => {
  beforeAll(async () => {
    await useDocumentStore.getState().openBytes({ name: 'subset-fonts.pdf', bytes: ORIGINAL });
  });

  it('attaches to the viewer document, edits, and reports dirtiness', async () => {
    await enterEditMode();
    expect(isEditorAttached()).toBe(true);
    expect(useViewStore.getState().tool).toBe('edit');
    expect(useViewStore.getState().tab).toBe('edit');

    const page = readPage(editorStore, 0);
    const fox = page.runs.find((r) => r.text.includes('quick brown fox'))!;
    const before = useDocumentStore.getState().pageRevisions[0];
    editorStore.dispatch(
      new EditTextCommand({
        pageIndex: 0,
        runId: fox.id,
        nextText: fox.text.replace('dog', 'cat'),
      }),
    );
    expect(useDocumentStore.getState().dirty).toBe(true);
    expect(useDocumentStore.getState().pageRevisions[0]).toBeGreaterThan(before!);

    const bytes = await currentDocumentBytes();
    const reopened = await PdfDocument.open(bytes!);
    expect(extractPageText(reopened, 0)).toContain('lazy cat');
    reopened.dispose();
  });

  it('survives a save (document replaced) and detaches on close', async () => {
    const bytes = (await currentDocumentBytes())!;
    await useDocumentStore.getState().replaceBytes(bytes);
    // The subscription re-attaches to the replaced document while editing.
    await new Promise((r) => setTimeout(r, 50));
    expect(isEditorAttached()).toBe(true);
    exitEditMode();
    expect(useViewStore.getState().tool).toBe('hand');
    useDocumentStore.getState().close();
    expect(isEditorAttached()).toBe(false);
    expect(editorStore.document).toBeNull();
  });
});
