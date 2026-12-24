// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { createPdfAgentSurface, type PdfAgentSurface } from '@/app/ai/agent-surface';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { viewStore } from '@/app/stores/viewStore';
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
  documentStore.getState().close();
  vi.restoreAllMocks();
});
async function setup(decorated = false) {
  await documentStore.getState().openBytes({ name: 'text.pdf', bytes: await makeFixture('text') });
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
  await surface.inspect({});
  await surface.beginRun({ runId: 'run', attachmentIds: [] });
}
const execute = (name: string, input: Record<string, unknown>) =>
  surface!.execute({ runId: 'run', call: { id: name, name, input } });
async function saved<T>(read: (doc: PdfDocument) => T): Promise<T> {
  const doc = await PdfDocument.open(documentStore.getState().file!.bytes);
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
  expect(viewStore.getState().scrollTarget?.page).toBe(0);
  expect(historyStore.getState().past).toHaveLength(0);
  expect(documentStore.getState().dirty).toBe(false);
});

it('PDF metadata and decoration tools edit through the normal commands and undo as one run', async () => {
  await setup(true);
  const group = readDecorationGroups(documentStore.getState().doc!)[0]!;
  for (const [name, input] of [
    ['pdf_metadata_set', { title: 'Agent title' }],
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
  expect(historyStore.getState().past.map((entry) => entry.run)).toEqual([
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
  expect(readDecorationGroups(documentStore.getState().doc!)).toHaveLength(1);
});

it("pdf_metadata_set writes the Info through Properties' path and pdf_metadata_read gives it", async () => {
  await setup();
  const before = documentStore.getState().file!.bytes;
  // no saved times (docs/format/README.md, Common metadata): the dates stay as they were
  const dates = await saved((doc) => {
    const { creationDate, modDate } = readMetadata(doc);
    return { creationDate, modDate };
  });
  // a field a PDF cannot hold is refused and changes nothing
  const refused = await execute('pdf_metadata_set', { title: 'X', license: 'MIT' });
  expect(refused).toMatchObject({ ok: false, code: 'invalid' });
  expect(JSON.stringify(refused)).toContain("a PDF's Info cannot hold it");
  expect(documentStore.getState().file!.bytes).toBe(before);
  expect(historyStore.getState().past).toHaveLength(0);

  const set = await execute('pdf_metadata_set', {
    title: 'Harbour',
    authors: [{ name: 'Ada Lovelace' }, { name: 'Grace Hopper' }],
    description: 'Boats',
    keywords: ['sea', 'port'],
    language: ['fr-CA', 'en'],
    creator: 'Writer',
  });
  expect(set).toMatchObject({ ok: true, value: { mutated: true } });
  // one history entry, as Properties' OK makes
  expect(historyStore.getState().past).toHaveLength(1);
  expect(documentStore.getState().dirty).toBe(true);
  const meta = await saved(readMetadata);
  expect(meta).toMatchObject({
    title: 'Harbour',
    author: 'Ada Lovelace; Grace Hopper',
    subject: 'Boats',
    keywords: 'sea; port',
    creator: 'Writer',
  });
  expect(meta).toMatchObject(dates);

  // an emptied field is removed, the others stay
  await execute('pdf_metadata_set', { keywords: [], description: '' });
  const read = await execute('pdf_metadata_read', {});
  expect(read.ok).toBe(true);
  const info = JSON.parse((read as { value: { output: string } }).value.output);
  expect(info).toMatchObject({
    title: 'Harbour',
    authors: [{ name: 'Ada Lovelace' }, { name: 'Grace Hopper' }],
    language: ['fr-CA'],
    creator: 'Writer',
  });
  expect(info).not.toHaveProperty('keywords');
  expect(info).not.toHaveProperty('description');
  expect(info.modDate ?? '').toBe(dates.modDate);
});

it('PDF additional tool gates cannot be widened by provider arguments', async () => {
  const source = await PdfDocument.open(await makeFixture('text'));
  encryptDocument(source, { userPassword: 'user', ownerPassword: 'owner', permissions: 0 });
  const bytes = source.save();
  source.dispose();
  await documentStore.getState().openBytes({ name: 'locked.pdf', bytes }, 'user');
  surface = createPdfAgentSurface();
  const context = await surface.inspect({});
  // pdf_security_read needs no permission (docs/spec/pdf-agent.md); the guide covers only it
  expect(context.ok && context.value.manifest.tools.map((tool) => tool.name)).toEqual([
    'guide',
    'pdf_security_read',
  ]);
  await surface.inspect({});
  await surface.beginRun({ runId: 'run', attachmentIds: [] });
  const file = await execute('guide', { topic: 'file' });
  expect(file.ok && file.value.output).toContain('pdf_security_read');
  expect(file.ok && file.value.output).not.toContain('pdf_metadata_set');
  const security = await execute('pdf_security_read', {});
  expect(security.ok && JSON.parse(security.value.output)).toMatchObject({ encrypted: true });
  expect(await execute('guide', { topic: 'pages' })).toMatchObject({
    ok: true,
    value: { isError: true },
  });
  expect(await execute('pdf_metadata_set', { title: 'Forbidden' })).toMatchObject({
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
  expect(documentStore.getState().dirty).toBe(false);
  expect(historyStore.getState().past).toHaveLength(0);
});
