// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { createPdfAgentSurface, type PdfAgentSurface } from '@/app/ai/agent-surface';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { useViewStore } from '@/app/stores/viewStore';
import { decorationActions } from '@/app/document/decoration-actions';
import { readMetadata } from '@/engine/pdfium/metadata';
import { encryptDocument } from '@/engine/pdfium/security';
import { readDecorationGroups } from '@/engine/pdfium/decoration-groups';
import { extractPageText } from '@/engine/pdfium/text';
import { PdfDocument } from '@/engine/pdfium/document';

let surface: PdfAgentSurface | undefined;
afterEach(() => {
  surface?.dispose();
  surface = undefined;
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
});
async function setup(decorated = false) {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'text.pdf', bytes: await makeFixture('text') });
  if (decorated)
    await decorationActions.watermark({
      kind: 'text',
      text: 'ORIGINAL MARK',
      pages: [0],
      opacity: 0.5,
      rotation: 25,
      position: 'center',
    });
  surface = createPdfAgentSurface();
  await surface.beginRun({ runId: 'run', attachmentIds: [] });
}
const execute = (name: string, input: Record<string, unknown>) =>
  surface!.execute({ runId: 'run', call: { id: name, name, input } });
async function saved<T>(read: (doc: PdfDocument) => T): Promise<T> {
  const doc = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  try {
    return read(doc);
  } finally {
    doc.dispose();
  }
}

it('PDF search and navigation use current helpers without file mutations', async () => {
  await setup();
  const result = await execute('pdf_text_search', {
    pages: [1],
    query: 'One True',
    matchCase: true,
    wholeWord: false,
  });
  expect(result.ok).toBe(true);
  const output = JSON.parse(result.ok ? result.value.output : '{}');
  expect(output.items).toEqual([expect.objectContaining({ page: 1, count: 8 })]);
  expect(await execute('pdf_navigate', { page: 1 })).toMatchObject({ ok: true });
  expect(useViewStore.getState().scrollTarget?.page).toBe(0);
  expect(useHistoryStore.getState().past).toHaveLength(0);
  expect(useDocumentStore.getState().dirty).toBe(false);
});

it('PDF metadata and decoration tools edit through the normal commands and undo as one run', async () => {
  await setup(true);
  const group = readDecorationGroups(useDocumentStore.getState().doc!)[0]!;
  for (const [name, input] of [
    ['pdf_metadata_set', { values: { title: 'Agent title' } }],
    ['pdf_decoration_remove', { groupId: group.id }],
    ['pdf_watermark_add', { pages: [1], text: 'AGENT MARK', opacity: 0.4, rotation: 0 }],
    [
      'pdf_header_footer_add',
      { pages: [1], header: 'Agent header', footer: '', margin: 20, size: 10 },
    ],
  ] as const)
    expect(await execute(name, input)).toMatchObject({ ok: true, value: { mutated: true } });
  expect(await saved((doc) => readMetadata(doc).title)).toBe('Agent title');
  const text = await saved((doc) => extractPageText(doc, 0));
  expect(text).not.toContain('ORIGINAL MARK');
  expect(text).toContain('AGENT MARK');
  expect(text).toContain('Agent header');
  expect(useHistoryStore.getState().past.map((entry) => entry.run)).toEqual([
    undefined,
    'run',
    'run',
    'run',
    'run',
  ]);
  await surface!.endRun({ runId: 'run' });
  expect(await surface!.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'undone' });
  expect(await saved((doc) => extractPageText(doc, 0))).toContain('ORIGINAL MARK');
  expect(await saved((doc) => readMetadata(doc).title)).not.toBe('Agent title');
  expect(readDecorationGroups(useDocumentStore.getState().doc!)).toHaveLength(1);
});

it('PDF additional tool gates cannot be widened by provider arguments', async () => {
  const source = await PdfDocument.open(await makeFixture('text'));
  encryptDocument(source, { userPassword: 'user', ownerPassword: 'owner', permissions: 0 });
  const bytes = source.save();
  source.dispose();
  await useDocumentStore.getState().openBytes({ name: 'locked.pdf', bytes }, 'user');
  surface = createPdfAgentSurface();
  const context = await surface.inspect({});
  expect(context.ok && context.value.manifest.tools).toEqual([]);
  await surface.beginRun({ runId: 'run', attachmentIds: [] });
  expect(await execute('pdf_metadata_set', { values: { title: 'Forbidden' } })).toMatchObject({
    ok: false,
  });
  expect(
    await execute('pdf_text_search', {
      pages: [1],
      query: 'Hello',
      matchCase: false,
      wholeWord: false,
    }),
  ).toMatchObject({ ok: false });
  expect(useDocumentStore.getState().dirty).toBe(false);
  expect(useHistoryStore.getState().past).toHaveLength(0);
});
