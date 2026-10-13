import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import {
  currentDocumentBytes,
  editorStore,
  enterEditMode,
  withTextFonts,
} from '@/app/editor/editorSession';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { readPage } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { setCjkFontSource, setFallbackFontSource } from '@/engine/text/config';
import { PdfDocument } from '@/engine/pdfium/document';
import { loadFontPackage, serveOwnOrigin } from '../engine/helpers/ownOrigin';
import { ensureFamilyFont, familyFontFor, resetFallbackFonts } from '@/engine/fonts/fallback';
import { extractPageText } from '@/engine/pdfium/text';
import { pageActions } from '@/app/document/pageActions';
import { readDocument } from '@/app/document/runDocumentOp';

const original = new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf'));
const cjk = new Uint8Array(readFileSync('tests/fixtures/fonts/NotoSansSC-Test.ttf'));

beforeAll(loadFontPackage, 120_000);
beforeEach(async () => {
  setFallbackFontSource({
    bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')),
  });
  setCjkFontSource({ url: 'https://fonts.test/cjk.ttf' });
  await useDocumentStore.getState().openBytes({ name: 'test.pdf', bytes: original });
  await enterEditMode();
  readPage(editorStore, 0);
  useUiStore.getState().clearError();
});
afterEach(() => {
  useDocumentStore.getState().close();
  vi.unstubAllGlobals();
});

describe('edits waiting for a font', () => {
  it('waits for the font before saving, applying queued edits in order', async () => {
    let finish!: (response: Response) => void;
    const fetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetch);
    const run = editorStore.getState().pages[0]!.runs[0]!;
    for (const text of ['中文', '中文测试']) {
      withTextFonts(text, () =>
        editorStore.dispatch(new EditTextCommand({ pageIndex: 0, runId: run.id, nextText: text })),
      );
    }
    let saved = false;
    const saving = currentDocumentBytes().then((bytes) => {
      saved = true;
      return bytes;
    });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(saved).toBe(false);
    expect(editorStore.getState().pages[0]!.runs[0]!.text).toBe(run.text);
    finish(new Response(cjk.slice().buffer));
    const bytes = await saving;
    const reopened = await PdfDocument.open(bytes!);
    expect(extractPageText(reopened, 0)).toContain('中文测试');
    expect(useUiStore.getState().busy).toBeNull();
    reopened.dispose();
  });

  it('leaves the original PDF unchanged and cancels a pending save when the font fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const edit = vi.fn();
    withTextFonts('中文', edit);
    expect(await currentDocumentBytes()).toBeNull();
    expect(edit).not.toHaveBeenCalled();
    expect(useDocumentStore.getState().dirty).toBe(false);
    expect(useUiStore.getState().errorDialog).not.toBeNull();
    expect(useUiStore.getState().busy).toBeNull();
  });

  it('discards the pending edit when the document is closed', async () => {
    let finish!: (response: Response) => void;
    const fetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetch);
    const edit = vi.fn();
    withTextFonts('中文', edit);
    const saving = currentDocumentBytes();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    useDocumentStore.getState().close();
    finish(new Response(cjk.slice().buffer));
    expect(await saving).toBeNull();
    expect(edit).not.toHaveBeenCalled();
  });

  it('a page operation started while an edit waits for its font applies after that edit', async () => {
    let finish!: (response: Response) => void;
    const fetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetch);
    const run = editorStore.getState().pages[0]!.runs[0]!;
    withTextFonts('中文', () =>
      editorStore.dispatch(new EditTextCommand({ pageIndex: 0, runId: run.id, nextText: '中文' })),
    );
    const rotating = pageActions.rotate([0], 1);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    finish(new Response(cjk.slice().buffer));
    expect(await rotating).toBe(true);
    const st = useDocumentStore.getState();
    expect(st.pages[0]!.rotation).toBe(1);
    const reopened = await PdfDocument.open(st.file!.bytes);
    try {
      expect(extractPageText(reopened, 0)).toContain('中文');
    } finally {
      reopened.dispose();
    }
  });

  it('a document read started while an edit waits for its font reads that edit', async () => {
    let finish!: (response: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            finish = resolve;
          }),
      ),
    );
    const run = editorStore.getState().pages[0]!.runs[0]!;
    withTextFonts('中文', () =>
      editorStore.dispatch(new EditTextCommand({ pageIndex: 0, runId: run.id, nextText: '中文' })),
    );
    const reading = readDocument('toImages', () => currentDocumentBytes());
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    finish(new Response(cjk.slice().buffer));
    const bytes = await reading;
    expect(bytes).not.toBeNull();
    const reopened = await PdfDocument.open(bytes!);
    try {
      expect(extractPageText(reopened, 0)).toContain('中文');
    } finally {
      reopened.dispose();
    }
  });

  it("typing in a document's own GladOffice family never waits; a chosen family does", async () => {
    resetFallbackFonts();
    serveOwnOrigin();
    // a document run named after an GladOffice font: edited at once, its face warmed meanwhile
    const edit = vi.fn();
    withTextFonts('Grape', edit, 'Gap', 'Inter');
    expect(edit).toHaveBeenCalledTimes(1);
    expect(useUiStore.getState().busy).toBeNull();
    await vi.waitFor(() => expect(familyFontFor('Inter', 'Grape')).not.toBeNull(), {
      timeout: 20_000,
    });
    // a run drawn in its chosen face waits for the characters that face lacks
    expect(await ensureFamilyFont('Roboto', 'Gap')).toBeNull();
    const later = vi.fn();
    withTextFonts('Grape', later, 'Gap', 'Roboto');
    expect(later).not.toHaveBeenCalled();
    expect(useUiStore.getState().busy).toBe('textFonts');
    await vi.waitFor(() => expect(later).toHaveBeenCalledTimes(1), { timeout: 20_000 });
    expect(familyFontFor('Roboto', 'Grape')).not.toBeNull();
  }, 30_000);
});
