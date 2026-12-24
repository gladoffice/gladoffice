// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import type { AgentHostPort, OfficeFile } from '@gladoffice/platform';
import type { PdfAgentSurface } from '@/app/ai/agent-surface';
import { pageActions } from '@/app/document/pageActions';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { PdfDocument } from '@/engine/pdfium/document';
import { writeBookmarks } from '@/engine/pdfium/bookmarks';
import { getPageBoxes } from '@/engine/pdfium/pages';
import { ALL_PERMISSIONS, encryptDocument, PERMISSION } from '@/engine/pdfium/security';
import { extractPageText } from '@/engine/pdfium/text';
import { numberedPages } from '../engine/helpers/page-tools';
import { call, openAgent, saved, send, textPdf, toolNames } from './helpers/agent-ops';

let agent: PdfAgentSurface | undefined;
afterEach(() => {
  agent?.dispose();
  agent = undefined;
  documentStore.getState().close();
  vi.restoreAllMocks();
});
const texts = (doc: PdfDocument) =>
  Array.from({ length: doc.pageCount }, (_, page) => extractPageText(doc, page).trim());

/** A host that reads attachment `a` as `bytes` named `name`. */
function attachments(name: string, bytes: Uint8Array) {
  return vi.fn<NonNullable<AgentHostPort['readAttachment']>>(async (request) => {
    const extension = name.slice(name.lastIndexOf('.') + 1);
    if (request.attachmentId !== 'a') return { ok: false, code: 'stale', message: 'gone' };
    if (!request.accept.includes(extension))
      return { ok: false, code: 'unsupported', message: 'not accepted' };
    return { ok: true, value: { name, bytes } };
  });
}

it('PDF agent replaces pages with pages of an attached PDF through the Replace pages command', async () => {
  const other = await PdfDocument.open(await numberedPages(3));
  const otherTexts = texts(other);
  other.dispose();
  const readAttachment = attachments('other.pdf', await numberedPages(3));
  agent = await openAgent(await textPdf(), { readAttachment });
  const replace = vi.spyOn(pageActions, 'replace');
  const [replaced, beyond] = await send(
    agent,
    'run',
    [
      call('pdf_pages_replace', { attachment: 0, pages: [2], sourcePages: [3, 1] }),
      call('pdf_pages_replace', { attachment: 0, pages: [1], sourcePages: [4] }),
    ],
    { attachmentIds: ['a'] },
  );
  expect(replaced).toMatchObject({ ok: true, value: { mutated: true } });
  expect(beyond).toMatchObject({ ok: false, code: 'invalid' });
  expect(replace).toHaveBeenCalledTimes(1);
  expect(await saved(texts)).toEqual(['Page one', otherTexts[2], otherTexts[0]]);
  expect(await agent.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'undone' });
  expect(await saved(texts)).toEqual(['Page one', 'Page two']);
});

it('PDF agent inserts pages of an attached PDF through the insert command', async () => {
  const other = await PdfDocument.open(await numberedPages(3));
  const otherTexts = texts(other);
  other.dispose();
  const readAttachment = attachments('other.pdf', await numberedPages(3));
  agent = await openAgent(await textPdf(), { readAttachment });
  const insert = vi.spyOn(pageActions, 'insertFromFile');
  expect(await toolNames(agent)).toContain('pdf_pages_insert_file');
  const [inserted, missing, beyond] = await send(
    agent,
    'run',
    [
      call('pdf_pages_insert_file', { attachment: 0, after: 1, pages: [3, 1] }),
      call('pdf_pages_insert_file', { attachment: 1, after: 0 }),
      call('pdf_pages_insert_file', { attachment: 0, after: 0, pages: [4] }),
    ],
    { attachmentIds: ['a'] },
  );
  expect(inserted).toMatchObject({ ok: true, value: { mutated: true } });
  expect(missing).toMatchObject({ ok: false, code: 'invalid' });
  expect(beyond).toMatchObject({ ok: false, code: 'invalid' });
  expect(insert).toHaveBeenCalledTimes(1);
  expect(readAttachment.mock.calls[0]![0]).toMatchObject({ runId: 'run', accept: ['pdf'] });
  expect(await saved(texts)).toEqual(['Page one', otherTexts[2], otherTexts[0], 'Page two']);
  expect(await agent.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'undone' });
  expect(documentStore.getState().pages).toHaveLength(2);

  const [merged] = await send(
    agent,
    'merge',
    [call('pdf_pages_insert_file', { attachment: 0, after: 2 })],
    { attachmentIds: ['a'] },
  );
  expect(merged).toMatchObject({ ok: true, value: { mutated: true } });
  expect(await saved(texts)).toEqual(['Page one', 'Page two', ...otherTexts]);
});

it('PDF agent refuses attachments that are not readable PDFs without a change', async () => {
  const locked = await PdfDocument.open(await textPdf());
  encryptDocument(locked, { userPassword: 'user', ownerPassword: 'owner', permissions: 0 });
  const lockedBytes = locked.save();
  locked.dispose();
  agent = await openAgent(await textPdf(), {
    readAttachment: attachments('locked.pdf', lockedBytes),
  });
  const [encrypted] = await send(
    agent,
    'run',
    [call('pdf_pages_insert_file', { attachment: 0, after: 0 })],
    { attachmentIds: ['a'] },
  );
  expect(encrypted).toMatchObject({ ok: false, code: 'invalid' });
  agent.dispose();
  agent = await openAgent(await textPdf(), {
    readAttachment: attachments('picture.png', new Uint8Array([1])),
  });
  const [picture] = await send(
    agent,
    'run',
    [call('pdf_pages_insert_file', { attachment: 0, after: 0 })],
    { attachmentIds: ['a'] },
  );
  expect(picture).toMatchObject({ ok: false, code: 'invalid' });
  expect(historyStore.getState().past).toHaveLength(0);
  agent.dispose();
  agent = await openAgent(await textPdf());
  expect(await toolNames(agent)).not.toContain('pdf_pages_insert_file');
});

it('PDF agent moves the pages of an assemble-only PDF and is offered no other edit', async () => {
  const locked = await PdfDocument.open(await textPdf());
  encryptDocument(locked, {
    userPassword: '',
    ownerPassword: 'owner',
    permissions: PERMISSION.ASSEMBLE,
  });
  const bytes = locked.save();
  locked.dispose();
  agent = await openAgent(bytes, {
    readAttachment: attachments('other.pdf', await numberedPages(1)),
  });
  const names = await toolNames(agent);
  expect(names).toEqual(
    expect.arrayContaining(['pdf_pages_rotate', 'pdf_pages_insert_file', 'pdf_pages_replace']),
  );
  for (const name of ['pdf_pages_resize', 'pdf_pages_crop', 'pdf_text_replace', 'pdf_read_pages'])
    expect(names).not.toContain(name);
  const [moved, refused] = await send(agent, 'run', [
    call('pdf_pages_reverse', {}),
    call('pdf_text_replace', { page: 1, find: 'one', replacement: 'x' }),
  ]);
  expect(moved).toMatchObject({ ok: true, value: { mutated: true } });
  expect(refused).toMatchObject({ ok: false });
  expect(historyStore.getState().past).toHaveLength(1);
});

it('PDF agent refuses pages of an attached PDF that does not allow copying', async () => {
  const locked = await PdfDocument.open(await textPdf());
  encryptDocument(locked, {
    userPassword: '',
    ownerPassword: 'owner',
    permissions: ALL_PERMISSIONS & ~PERMISSION.COPY,
  });
  const lockedBytes = locked.save();
  locked.dispose();
  agent = await openAgent(await textPdf(), {
    readAttachment: attachments('locked.pdf', lockedBytes),
  });
  const [refused] = await send(
    agent,
    'run',
    [call('pdf_pages_insert_file', { attachment: 0, after: 0 })],
    { attachmentIds: ['a'] },
  );
  expect(refused).toMatchObject({
    ok: false,
    code: 'forbidden',
    message: expect.stringMatching(/do not allow copying/),
  });
  expect(historyStore.getState().past).toHaveLength(0);
});

it('PDF agent extracts and splits pages into background tabs and leaves the source unchanged', async () => {
  const opened: OfficeFile[] = [];
  agent = await openAgent(await numberedPages(5), { openOutput: (file) => opened.push(file) });
  const before = documentStore.getState().file!.bytes;
  const [extract, split, ranges, overlapping] = await send(agent, 'run', [
    call('pdf_pages_extract', { pages: [4, 2] }),
    call('pdf_pages_split', { every: 2 }),
    call('pdf_pages_split', {
      ranges: [
        { first: 1, last: 1 },
        { first: 2, last: 5 },
      ],
    }),
    call('pdf_pages_split', { every: 2, ranges: [{ first: 1, last: 1 }] }),
  ]);
  expect([extract, split, ranges].map((reply) => reply.ok && reply.value.mutated)).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
  expect(overlapping).toMatchObject({ ok: false, code: 'invalid' });
  expect(documentStore.getState().file!.bytes).toBe(before);
  expect(historyStore.getState().past).toHaveLength(0);
  expect(opened.map((file) => file.name)).toEqual([
    'source-pages.pdf',
    'source-1-2.pdf',
    'source-3-4.pdf',
    'source-5-5.pdf',
    'source-1-1.pdf',
    'source-2-5.pdf',
  ]);
  const source = await PdfDocument.open(before);
  const all = texts(source);
  source.dispose();
  const read = async (file: OfficeFile) => {
    const doc = await PdfDocument.open(file.bytes);
    try {
      return texts(doc);
    } finally {
      doc.dispose();
    }
  };
  expect(await read(opened[0]!)).toEqual([all[3], all[1]]);
  expect(await read(opened[5]!)).toEqual(all.slice(1));
});

it('PDF agent offers page outputs only with new tabs and caps the number of parts', async () => {
  agent = await openAgent(await numberedPages(25));
  expect(await toolNames(agent)).not.toContain('pdf_pages_split');
  agent.dispose();
  const opened: OfficeFile[] = [];
  agent = await openAgent(await numberedPages(25), { openOutput: (file) => opened.push(file) });
  const [tooMany] = await send(agent, 'run', [call('pdf_pages_split', { every: 1 })]);
  expect(tooMany).toMatchObject({ ok: false, code: 'invalid' });
  expect(opened).toHaveLength(0);
});

it('PDF agent says what extracted and split pages leave behind', async () => {
  const doc = await PdfDocument.open(await textPdf());
  writeBookmarks(doc, [{ title: 'Two', pageIndex: 1, children: [] }]);
  const bytes = doc.save();
  doc.dispose();
  agent = await openAgent(bytes, { openOutput: () => true });
  const replies = await send(agent, 'run', [
    call('pdf_pages_extract', { pages: [1] }),
    call('pdf_pages_split', { every: 1 }),
  ]);
  for (const reply of replies)
    expect(reply.ok && reply.value.output).toContain('Not copied from the original: bookmarks.');
});

it('PDF agent crops and restores pages through the crop command', async () => {
  agent = await openAgent(await textPdf());
  const crop = vi.spyOn(pageActions, 'crop');
  const full = await saved((doc) => getPageBoxes(doc, 0).crop);
  const [cropped, tooMuch, empty] = await send(agent, 'crop', [
    call('pdf_pages_crop', { pages: [1], top: 72, left: 36 }),
    call('pdf_pages_crop', { pages: [2], top: 5000 }),
    call('pdf_pages_crop', { pages: [2] }),
  ]);
  expect(cropped).toMatchObject({ ok: true, value: { mutated: true } });
  expect(tooMuch).toMatchObject({ ok: false, code: 'invalid' });
  expect(empty).toMatchObject({ ok: false, code: 'invalid' });
  expect(crop).toHaveBeenCalledTimes(1);
  expect(await saved((doc) => getPageBoxes(doc, 0).crop)).toEqual({
    ...full,
    left: full.left + 36,
    top: full.top - 72,
  });
  expect(await agent.undoRun({ runId: 'crop' })).toEqual({ ok: true, value: 'undone' });
  expect(await saved((doc) => getPageBoxes(doc, 0).crop)).toEqual(full);
  await send(agent, 'again', [call('pdf_pages_crop', { pages: [1, 2], bottom: 100 })]);
  const [reset] = await send(agent, 'reset', [
    call('pdf_pages_crop', { pages: [1, 2], reset: true }),
  ]);
  expect(reset).toMatchObject({ ok: true, value: { mutated: true } });
  expect(await saved((doc) => getPageBoxes(doc, 1).crop)).toEqual(
    await saved((doc) => getPageBoxes(doc, 1).media),
  );
  expect(await agent.undoRun({ runId: 'reset' })).toEqual({ ok: true, value: 'undone' });
  expect((await saved((doc) => getPageBoxes(doc, 1).crop)).bottom).toBe(
    (await saved((doc) => getPageBoxes(doc, 1).media)).bottom + 100,
  );
});
