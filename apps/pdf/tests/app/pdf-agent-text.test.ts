// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { addDisplayedText } from '../engine/helpers/page-tools';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { createSelfSignedId, signDocument, verifySignatures } from '@/engine/sign';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { createPdfAgentSurface, pdfSelection, type PdfAgentSurface } from '@/app/ai/agent-surface';

let surface: PdfAgentSurface | undefined;
afterEach(() => {
  surface?.dispose();
  surface = undefined;
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
});
async function setup(options: { selection?: boolean; bytes?: Uint8Array } = {}) {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'text.pdf', bytes: options.bytes ?? (await makeFixture('text')) });
  surface = createPdfAgentSurface();
  const selectionId = options.selection
    ? surface.captureSelection(pdfSelection('One True', [1]))!
    : undefined;
  expect(
    await surface.beginRun({
      runId: 'run',
      attachmentIds: [],
      ...(selectionId ? { selectionId } : {}),
    }),
  ).toMatchObject({ ok: true });
  return surface;
}
const execute = (name: string, input: Record<string, unknown> = {}) =>
  surface!.execute({ runId: 'run', call: { id: name, name, input } });
async function savedText(): Promise<string> {
  const saved = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  try {
    return extractPageText(saved, 0);
  } finally {
    saved.dispose();
  }
}

it('PDF selected-text replacement uses real editor commands and preserves text outside the scope', async () => {
  await setup({ selection: true });
  expect(await execute('pdf_replace_selection', { replacement: 'Reviewed' })).toMatchObject({
    ok: true,
    value: { mutated: true },
  });
  expect(await savedText()).toBe('Hello Reviewed PDF');
  // The run keeps working on its own result.
  expect(await execute('pdf_read_selection')).toMatchObject({
    ok: true,
    value: { output: 'Reviewed' },
  });
  expect(await execute('pdf_replace_selection', { replacement: 'Checked' })).toMatchObject({
    ok: true,
  });
  expect(await savedText()).toBe('Hello Checked PDF');
  expect(useHistoryStore.getState().past.map((entry) => entry.run)).toEqual(['run', 'run']);
});

it('PDF selected-text redaction removes only captured content from saved PDF bytes', async () => {
  await setup({ selection: true });
  expect(await execute('pdf_redact_selection')).toMatchObject({
    ok: true,
    value: { mutated: true },
  });
  const text = await savedText();
  expect(text).not.toContain('One True');
  expect(text).toContain('Hello');
  expect(text).toContain('PDF');
});

it('PDF text replacement rejects ambiguous same-text targets without a source mutation', async () => {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'text.pdf', bytes: await makeFixture('text') });
  await runDocumentOp('duplicate text', (doc) => {
    addDisplayedText(doc, 0, 'Hello GladOffice PDF', 40, 300);
  });
  const bytes = useDocumentStore.getState().file!.bytes;
  await setup({ bytes });
  const before = useDocumentStore.getState().file;
  expect(
    await execute('pdf_text_replace', { page: 1, find: 'One True', replacement: 'Wrong' }),
  ).toMatchObject({ ok: false, code: 'unsupported' });
  expect(useDocumentStore.getState().file).toBe(before);
  expect(useHistoryStore.getState().past).toHaveLength(0);
});

it.each(['replace', 'redact'] as const)(
  'PDF scoped %s cannot commit after the run is stopped during isolated reopen',
  async (kind) => {
    await setup({ selection: true });
    const before = useDocumentStore.getState().file;
    const open = PdfDocument.open;
    let stopped: Promise<unknown> | undefined;
    vi.spyOn(PdfDocument, 'open').mockImplementation(async (...args) => {
      const doc = await open(...args);
      stopped ??= surface!.endRun({ runId: 'run' });
      return doc;
    });
    expect(
      await execute(
        kind === 'replace' ? 'pdf_replace_selection' : 'pdf_redact_selection',
        kind === 'replace' ? { replacement: 'Late' } : {},
      ),
    ).toMatchObject({ ok: false });
    await stopped;
    expect(useDocumentStore.getState().file).toBe(before);
    expect(useHistoryStore.getState().past).toHaveLength(0);
  },
);

async function signedText(): Promise<Uint8Array> {
  const { id } = await createSelfSignedId({ name: 'Agent Test', password: 'test', days: 1 });
  return signDocument(await makeFixture('text'), { id, pageIndex: 0 });
}
function signatureIntact(): boolean {
  const { doc, file } = useDocumentStore.getState();
  return verifySignatures(doc!, file!.bytes)[0]?.intact === true;
}

it('PDF agent redaction refuses a signed source with a message', async () => {
  await setup({ bytes: await signedText() });
  const before = useDocumentStore.getState().file;
  const reply = await execute('pdf_redact_text', { page: 1, find: 'True' });
  expect(reply).toMatchObject({ ok: false, code: 'unsupported' });
  expect(!reply.ok && reply.message).toMatch(/signed PDF/);
  expect(useDocumentStore.getState().file).toBe(before);
  expect(signatureIntact()).toBe(true);
});

it("PDF agent edits keep a signed source's signature", async () => {
  await setup({ bytes: await signedText() });
  expect(
    await execute('pdf_notes_add', {
      page: 1,
      rect: { left: 300, bottom: 30, right: 320, top: 50 },
      contents: 'Checked',
    }),
  ).toMatchObject({ ok: true, value: { mutated: true } });
  expect(signatureIntact()).toBe(true);
  expect(await execute('pdf_pages_rotate', { pages: [1], quarterTurns: 1 })).toMatchObject({
    ok: true,
    value: { mutated: true },
  });
  expect(useDocumentStore.getState().pages[0]!.rotation).toBe(1);
  expect(signatureIntact()).toBe(true);
});
