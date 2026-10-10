// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { addDisplayedText } from '../engine/helpers/page-tools';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';

let surface: ReturnType<typeof createPdfAgentSurface> | undefined;
afterEach(() => {
  surface?.dispose();
  surface = undefined;
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
});
async function setup(selection = false) {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'text.pdf', bytes: await makeFixture('text') });
  surface = createPdfAgentSurface({ sessionId: 'text' });
  await surface.setAccess({ generation: 1, available: true });
  const captured = selection ? surface.captureSelection({ pages: [1], text: 'One True' }) : null;
  const context = await surface.inspect({
    requestId: 'inspect',
    sessionId: 'text',
    ...(captured?.ok ? { selectionId: captured.value.selectionId } : {}),
  });
  if (!context.ok) throw new Error(context.message);
  await surface.beginRun({
    requestId: 'begin',
    sessionId: 'text',
    runId: 'run',
    contextId: context.value.contextId,
    expected: context.value.stamp,
    policyRevision: context.value.manifest.policyRevision,
    accessGeneration: 1,
    attachmentIds: [],
  });
  return context.value;
}

it('PDF selected-text replacement uses real editor commands and preserves text outside the scope', async () => {
  const context = await setup(true);
  expect(context.manifest.tools.some((tool) => tool.tool.name === 'pdf_replace_selection')).toBe(
    true,
  );
  const result = await surface!.execute({
    requestId: 'replace',
    sessionId: 'text',
    runId: 'run',
    operationId: 'replace',
    expected: context.stamp,
    call: { id: 'replace', name: 'pdf_replace_selection', input: { replacement: 'Reviewed' } },
  });
  expect(result).toMatchObject({
    ok: true,
    value: {
      execution: { mutated: true },
      receipts: [expect.objectContaining({ kind: 'source-edit' })],
    },
  });
  const saved = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  try {
    expect(extractPageText(saved, 0)).toBe('Hello Reviewed PDF');
  } finally {
    saved.dispose();
  }
  expect(useHistoryStore.getState().past).toHaveLength(1);
});

it('PDF text selective undo retains a later unrelated text insertion', async () => {
  const context = await setup();
  const result = await surface!.execute({
    requestId: 'replace',
    sessionId: 'text',
    runId: 'run',
    operationId: 'replace',
    expected: context.stamp,
    call: {
      id: 'replace',
      name: 'pdf_text_replace',
      input: { page: 1, find: 'One True', replacement: 'Reviewed' },
    },
  });
  expect(result).toMatchObject({
    ok: true,
    value: { receipts: [expect.objectContaining({ undo: 'selective' })] },
  });
  await surface!.endRun({ requestId: 'end', sessionId: 'text', runId: 'run', outcome: 'finished' });
  await runDocumentOp('manual', (doc) => {
    addDisplayedText(doc, 0, 'Unrelated manual text', 40, 300);
  });
  const current = await surface!.inspect({ requestId: 'current', sessionId: 'text' });
  if (!current.ok) throw new Error(current.message);
  expect(
    await surface!.undo({
      requestId: 'undo',
      sessionId: 'text',
      target: { runId: 'run' },
      expected: current.value.stamp,
    }),
  ).toMatchObject({ ok: true, value: { status: 'undone' } });
  const saved = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  try {
    expect(extractPageText(saved, 0)).toContain('Hello GladOffice PDF');
    expect(extractPageText(saved, 0)).toContain('Unrelated manual text');
  } finally {
    saved.dispose();
  }
});

it('PDF selected-text redaction removes only captured content from saved PDF bytes', async () => {
  const context = await setup(true);
  const result = await surface!.execute({
    requestId: 'redact',
    sessionId: 'text',
    runId: 'run',
    operationId: 'redact',
    expected: context.stamp,
    call: { id: 'redact', name: 'pdf_redact_selection', input: {} },
  });
  expect(result).toMatchObject({
    ok: true,
    value: {
      execution: { mutated: true },
      receipts: [expect.objectContaining({ undo: 'selective' })],
    },
  });
  const saved = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  try {
    const text = extractPageText(saved, 0);
    expect(text).not.toContain('One True');
    expect(text).toContain('Hello');
    expect(text).toContain('PDF');
  } finally {
    saved.dispose();
  }
});

it('PDF text replacement rejects ambiguous same-text targets without a source mutation', async () => {
  await setup();
  await surface!.endRun({ requestId: 'end', sessionId: 'text', runId: 'run', outcome: 'finished' });
  await runDocumentOp('duplicate text', (doc) => {
    addDisplayedText(doc, 0, 'Hello GladOffice PDF', 40, 300);
  });
  const fresh = await surface!.inspect({ requestId: 'fresh', sessionId: 'text' });
  if (!fresh.ok) throw new Error(fresh.message);
  await surface!.beginRun({
    requestId: 'begin2',
    sessionId: 'text',
    runId: 'run2',
    contextId: fresh.value.contextId,
    expected: fresh.value.stamp,
    policyRevision: fresh.value.manifest.policyRevision,
    accessGeneration: 1,
    attachmentIds: [],
  });
  const before = useDocumentStore.getState().file;
  const history = useHistoryStore.getState().past;
  expect(
    await surface!.execute({
      requestId: 'ambiguous',
      sessionId: 'text',
      runId: 'run2',
      operationId: 'ambiguous',
      expected: fresh.value.stamp,
      call: {
        id: 'ambiguous',
        name: 'pdf_text_replace',
        input: { page: 1, find: 'One True', replacement: 'Wrong' },
      },
    }),
  ).toMatchObject({ ok: false, code: 'unsupported' });
  expect(useDocumentStore.getState().file).toBe(before);
  expect(useHistoryStore.getState().past).toBe(history);
});

it.each(['replace', 'redact'] as const)(
  'PDF scoped %s cannot commit after provider revocation during isolated reopen',
  async (kind) => {
    const context = await setup(true);
    const before = useDocumentStore.getState().file;
    const open = PdfDocument.open;
    let called = false;
    let revoked: Promise<unknown> | undefined;
    vi.spyOn(PdfDocument, 'open').mockImplementation(async (...args) => {
      const doc = await open(...args);
      if (!called) {
        called = true;
        revoked = surface!.setAccess({ generation: 2, available: false });
      }
      return doc;
    });
    expect(
      await surface!.execute({
        requestId: 'late',
        sessionId: 'text',
        runId: 'run',
        operationId: 'late',
        expected: context.stamp,
        call: {
          id: 'late',
          name: kind === 'replace' ? 'pdf_replace_selection' : 'pdf_redact_selection',
          input: kind === 'replace' ? { replacement: 'Late' } : {},
        },
      }),
    ).toMatchObject({ ok: false });
    await revoked;
    expect(useDocumentStore.getState().file).toBe(before);
    expect(useHistoryStore.getState().past).toHaveLength(0);
  },
);
