// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { addDisplayedText } from '../engine/helpers/page-tools';
import { buildClassicPdf, streamBody } from '../engine/text/pdfFixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { createSelfSignedId, signDocument, verifySignatures } from '@/engine/sign';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { createPdfAgentSurface, pdfSelection, type PdfAgentSurface } from '@/app/ai/agent-surface';

let surface: PdfAgentSurface | undefined;
afterEach(() => {
  surface?.dispose();
  surface = undefined;
  documentStore.getState().close();
  vi.restoreAllMocks();
});
async function setup(options: { selection?: boolean; bytes?: Uint8Array } = {}) {
  await documentStore
    .getState()
    .openBytes({ name: 'text.pdf', bytes: options.bytes ?? (await makeFixture('text')) });
  surface = createPdfAgentSurface();
  const selectionId = options.selection
    ? surface.captureSelection(pdfSelection('One True', [1]))!
    : undefined;
  await surface.inspect({});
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
  const saved = await PdfDocument.open(documentStore.getState().file!.bytes);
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
  expect(await savedText()).toBe('Hello Reviewed Doc');
  // The run keeps working on its own result.
  expect(await execute('pdf_read_selection')).toMatchObject({
    ok: true,
    value: { output: 'Reviewed' },
  });
  expect(await execute('pdf_replace_selection', { replacement: 'Checked' })).toMatchObject({
    ok: true,
  });
  expect(await savedText()).toBe('Hello Checked Doc');
  expect(historyStore.getState().past.map((entry) => entry.run)).toEqual(['run', 'run']);
});

it('PDF text replacement writes $ signs as given', async () => {
  await setup();
  expect(
    await execute('pdf_text_replace', {
      page: 1,
      find: 'One True',
      replacement: "US$'000 $& $$",
    }),
  ).toMatchObject({ ok: true, value: { mutated: true } });
  expect(await savedText()).toBe("Hello US$'000 $& $$ Doc");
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
  expect(text).toContain('Doc');
});

it('PDF text replacement rejects ambiguous same-text targets without a source mutation', async () => {
  await documentStore.getState().openBytes({ name: 'text.pdf', bytes: await makeFixture('text') });
  await runDocumentOp('duplicate text', (doc) => {
    addDisplayedText(doc, 0, 'Hello One True Doc', 40, 300);
  });
  const bytes = documentStore.getState().file!.bytes;
  await setup({ bytes });
  const before = documentStore.getState().file;
  expect(
    await execute('pdf_text_replace', { page: 1, find: 'One True', replacement: 'Wrong' }),
  ).toMatchObject({ ok: false, code: 'unsupported' });
  expect(documentStore.getState().file).toBe(before);
  expect(historyStore.getState().past).toHaveLength(0);
});

it.each(['replace', 'redact'] as const)(
  'PDF scoped %s cannot commit after the run is stopped during isolated reopen',
  async (kind) => {
    await setup({ selection: true });
    const before = documentStore.getState().file;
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
    expect(documentStore.getState().file).toBe(before);
    expect(historyStore.getState().past).toHaveLength(0);
  },
);

async function signedText(): Promise<Uint8Array> {
  const { id } = await createSelfSignedId({ name: 'Agent Test', password: 'test', days: 1 });
  return signDocument(await makeFixture('text'), { id, pageIndex: 0 });
}
function signatureIntact(): boolean {
  const { doc, file } = documentStore.getState();
  return verifySignatures(doc!, file!.bytes)[0]?.intact === true;
}

it('PDF agent redaction refuses a signed source with a message', async () => {
  await setup({ bytes: await signedText() });
  const before = documentStore.getState().file;
  const reply = await execute('pdf_redact_text', { page: 1, find: 'True' });
  expect(reply).toMatchObject({ ok: false, code: 'unsupported' });
  expect(!reply.ok && reply.message).toMatch(/signed PDF/);
  expect(documentStore.getState().file).toBe(before);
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
  expect(documentStore.getState().pages[0]!.rotation).toBe(1);
  expect(signatureIntact()).toBe(true);
});

async function twoLines(): Promise<Uint8Array> {
  const fixture = await PdfDocument.open(await makeFixture('two-pages'));
  addDisplayedText(fixture, 0, 'The first line of text,', 40, 100);
  addDisplayedText(fixture, 0, 'and the second line.', 40, 114);
  addDisplayedText(fixture, 1, 'Call the phone number today', 40, 100);
  const bytes = fixture.save();
  fixture.dispose();
  return bytes;
}

it('PDF agent replaces a multi-line selection line by line in one history entry', async () => {
  await documentStore.getState().openBytes({ name: 'lines.pdf', bytes: await twoLines() });
  surface = createPdfAgentSurface();
  const selectionId = surface.captureSelection(
    pdfSelection('first line of text,\r\nand the second line.', [1]),
  )!;
  await surface.inspect({});
  await surface.beginRun({ runId: 'run', attachmentIds: [], selectionId });
  expect(
    await execute('pdf_replace_selection', {
      replacement: 'opening line, reworded,\nand the closing one.',
    }),
  ).toMatchObject({ ok: true, value: { mutated: true } });
  const text = await savedText();
  expect(text).toContain('The opening line, reworded,');
  expect(text).toContain('and the closing one.');
  expect(historyStore.getState().past).toHaveLength(1);
});

it('PDF agent refuses a multi-line replacement with a different number of lines', async () => {
  await documentStore.getState().openBytes({ name: 'lines.pdf', bytes: await twoLines() });
  surface = createPdfAgentSurface();
  const selectionId = surface.captureSelection(
    pdfSelection('first line of text,\r\nand the second line.', [1]),
  )!;
  await surface.inspect({});
  await surface.beginRun({ runId: 'run', attachmentIds: [], selectionId });
  expect(
    await execute('pdf_replace_selection', { replacement: 'one long rewritten sentence.' }),
  ).toMatchObject({
    ok: false,
    code: 'invalid',
    message: expect.stringContaining('exactly 2 lines'),
  });
  expect(historyStore.getState().past).toHaveLength(0);
});

it('PDF agent redacts several phrases of a page that becomes a picture', async () => {
  const bytes = buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 300 300] >>' },
      {
        num: 3,
        body: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
      },
      {
        num: 4,
        body: streamBody(
          '',
          'q 300 0 0 300 0 0 cm BI /W 1 /H 1 /CS /G /BPC 8 ID \xf0 EI Q BT /F1 12 Tf 40 200 Td (John Smithson 1984) Tj ET',
        ),
      },
      { num: 5, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
    ],
    1,
  );
  await setup({ bytes });
  const targets = ['Smithson', '1984'].map((find) => ({ page: 1, find }));
  expect(await execute('pdf_redact_text', { targets })).toMatchObject({
    ok: true,
    value: { mutated: true, output: expect.stringContaining('page 1 became a picture') },
  });
  expect(await savedText()).toBe('');
});

it('PDF agent redacts a batch of targets in one history entry', async () => {
  await setup({ bytes: await twoLines() });
  const reply = await execute('pdf_redact_text', {
    targets: [
      { page: 1, find: 'second line' },
      { page: 2, find: 'phone number' },
    ],
  });
  expect(reply).toMatchObject({
    ok: true,
    value: { mutated: true, summary: 'Redacted “second line”, “phone number” (2 places)' },
  });
  expect(historyStore.getState().past).toHaveLength(1);
  const saved = await PdfDocument.open(documentStore.getState().file!.bytes);
  try {
    expect(extractPageText(saved, 0)).not.toContain('second line');
    expect(extractPageText(saved, 1)).not.toContain('phone number');
    expect(extractPageText(saved, 1)).toContain('Call the');
  } finally {
    saved.dispose();
  }
});
