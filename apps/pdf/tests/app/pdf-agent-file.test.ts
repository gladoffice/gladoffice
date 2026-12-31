// SPDX-License-Identifier: Apache-2.0
import { randomBytes } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { FakePdfiumWorker, stubPdfiumWorker } from './helpers/pdfium-worker';
import type { PdfAgentSurface } from '@/app/ai/agent-surface';
import { bookmarkActions } from '@/app/navigation/bookmark-actions';
import { protectActions } from '@/app/protect/protectActions';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { readBookmarks } from '@/engine/pdfium/bookmarks';
import { readMetadata } from '@/engine/pdfium/metadata';
import { addAttachment, listAttachments } from '@/engine/pdfium/attachments';
import { PdfDocument } from '@/engine/pdfium/document';
import { addLink } from '@/engine/pdfium/links';
import { readPdfSections } from '@/headless/read-sections';
import { imagesToPdf } from '@/engine/convert';
import { setPlatform, type Platform } from '@/platform';
import { call, openAgent, saved, send, textPdf } from './helpers/agent-ops';
import { taggedPdf } from '../engine/helpers/tagged';

let agent: PdfAgentSurface | undefined;
afterEach(() => {
  agent?.dispose();
  agent = undefined;
  documentStore.getState().close();
  vi.restoreAllMocks();
});

it('PDF agent reads and replaces the bookmark outline through the bookmark command', async () => {
  agent = await openAgent(await textPdf());
  const write = vi.spyOn(bookmarkActions, 'write');
  const items = [
    { title: 'Intro', level: 1, page: 1 },
    { title: 'Detail', level: 2, page: 2 },
    { title: 'Site', level: 1, uri: 'https://example.com/' },
  ];
  const [set, skipped, both, script] = await send(agent, 'run', [
    call('pdf_bookmarks_set', { items }),
    call('pdf_bookmarks_set', { items: [{ title: 'Deep', level: 2, page: 1 }] }),
    call('pdf_bookmarks_set', {
      items: [{ title: 'Both', level: 1, page: 1, uri: 'https://example.com/' }],
    }),
    call('pdf_bookmarks_set', {
      items: [{ title: 'Script', level: 1, uri: 'javascript:alert(1)' }],
    }),
  ]);
  expect(set).toMatchObject({ ok: true, value: { mutated: true } });
  expect([skipped, both, script].map((reply) => !reply.ok && reply.code)).toEqual([
    'invalid',
    'invalid',
    'invalid',
  ]);
  expect(write).toHaveBeenCalledTimes(1);
  expect(await saved(readBookmarks)).toMatchObject([
    { title: 'Intro', pageIndex: 0, children: [{ title: 'Detail', pageIndex: 1 }] },
    { title: 'Site', uri: 'https://example.com/' },
  ]);
  const [list] = await send(agent, 'read', [call('pdf_bookmarks_list')]);
  expect(list!.ok && JSON.parse(list!.value.output).items).toMatchObject(items);
  expect(await agent.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'undone' });
  expect(await saved(readBookmarks)).toEqual([]);
});

it('PDF agent reads what a PDF lacks for accessibility and mends it in one undoable step', async () => {
  const { bytes, ids } = await taggedPdf();
  agent = await openAgent(bytes);
  const report = async () => {
    const [read] = await send(agent!, 'read', [call('pdf_metadata_read')]);
    return read!.ok && JSON.parse(read!.value.output).accessibility;
  };
  expect(await report()).toMatchObject({
    tagged: true,
    pages_without_tab_order: [2],
    figures_without_alt: [{ id: ids.photo, page: 1 }, { id: ids.chart }, { id: ids.ornament }],
  });
  const [set, unknown] = await send(agent, 'run', [
    call('pdf_accessibility_set', {
      tabOrder: 'auto',
      figures: [{ id: ids.photo, alt: 'A house' }],
    }),
    call('pdf_accessibility_set', { figures: [{ id: 1, alt: 'A house' }] }),
  ]);
  expect(set).toMatchObject({ ok: true, value: { mutated: true } });
  expect(unknown).toMatchObject({ ok: false, code: 'invalid' });
  expect(await report()).toMatchObject({
    pages_without_tab_order: [],
    figures_without_alt: [{ id: ids.chart }, { id: ids.ornament }],
  });
  expect(await agent.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'undone' });
  expect((await report()).figures_without_alt).toHaveLength(3);
});

it('PDF agent reads links, attachments and security as pdf read does', async () => {
  const fixture = await PdfDocument.open(await textPdf());
  addLink(
    fixture,
    0,
    { left: 72, bottom: 90, right: 220, top: 110 },
    { uri: 'https://example.com' },
  );
  addLink(fixture, 1, { left: 72, bottom: 90, right: 220, top: 110 }, { pageIndex: 0 });
  addAttachment(fixture, 'data.csv', new TextEncoder().encode('a,b\n'), 'Figures', 'text/csv');
  const bytes = fixture.save();
  fixture.dispose();
  agent = await openAgent(bytes);
  const [links, files, security, past] = await send(agent, 'read', [
    call('pdf_links_list', { pages: [1, 2] }),
    call('pdf_attachments_list'),
    call('pdf_security_read'),
    call('pdf_links_list', { pages: [3] }),
  ]);
  const output = (reply: typeof links) => reply!.ok && JSON.parse(reply!.value.output);
  expect(output(links).items).toMatchObject([
    { page: 1, uri: 'https://example.com' },
    { page: 2, target: 1 },
  ]);
  expect(output(files).items).toEqual([
    { name: 'data.csv', description: 'Figures', mimeType: 'text/csv', size: 4 },
  ]);
  expect(output(security)).toMatchObject({
    encrypted: false,
    permissions: { modify: true, copy: true },
    signatures: [],
  });
  expect(past).toMatchObject({ ok: false, code: 'invalid' });
  // the same items as `pdf read --with links,attachments,security`
  expect(
    await readPdfSections(bytes, { pages: [1, 2], sections: ['links', 'attachments', 'security'] }),
  ).toEqual({
    links: output(links).items,
    attachments: output(files).items,
    security: output(security),
  });
});

it('PDF agent attaches a Send attachment and removes an attached file', async () => {
  const csv = new TextEncoder().encode('a,b\n');
  agent = await openAgent(await textPdf(), {
    readAttachment: async ({ accept }) =>
      accept.includes('csv')
        ? { ok: true, value: { name: 'data.csv', bytes: csv } }
        : { ok: false, code: 'unsupported', message: 'no' },
  });
  const [added, twice] = await send(
    agent,
    'attach',
    [
      call('pdf_attachment_add', { attachment: 0, description: 'Figures' }),
      call('pdf_attachment_add', { attachment: 0 }),
    ],
    { attachmentIds: ['a1'] },
  );
  expect(added).toMatchObject({ ok: true });
  expect(twice).toMatchObject({ ok: false, code: 'invalid' });
  expect(await saved((doc) => listAttachments(doc))).toMatchObject([
    { name: 'data.csv', description: 'Figures', size: 4 },
  ]);
  const [removed, missing] = await send(agent, 'detach', [
    call('pdf_attachment_remove', { name: 'data.csv' }),
    call('pdf_attachment_remove', { name: 'data.csv' }),
  ]);
  expect(removed).toMatchObject({ ok: true });
  expect(missing).toMatchObject({ ok: false, code: 'invalid' });
  expect(await saved((doc) => listAttachments(doc))).toEqual([]);
});

it('PDF agent pdf_extract saves an attached file and the page images through the save dialog', async () => {
  const fixture = await PdfDocument.open(
    await imagesToPdf([{ width: 20, height: 10, rgba: new Uint8Array(800).fill(120) }]),
  );
  const csv = new TextEncoder().encode('a,b\n');
  addAttachment(fixture, 'data.csv', csv, 'Figures', 'text/csv');
  const bytes = fixture.save();
  fixture.dispose();
  const saveAs = vi.fn<Platform['saveAs']>().mockResolvedValue({ ok: true });
  setPlatform({ saveAs, openFiles: vi.fn(), openExternal: vi.fn() });
  agent = await openAgent(bytes);
  const [file, images, mixed] = await send(agent, 'extract', [
    call('pdf_extract', { what: 'attachment', name: 'data.csv' }),
    call('pdf_extract', { what: 'images', format: 'png' }),
    call('pdf_extract', { what: 'images', name: 'data.csv' }),
  ]);
  expect(file).toMatchObject({ ok: true, value: { output: 'Saved "data.csv".' } });
  expect(images).toMatchObject({ ok: true, value: { output: 'Saved the images.' } });
  expect(mixed).toMatchObject({ ok: false, code: 'invalid' });
  expect(saveAs.mock.calls.map(([name]) => name)).toEqual([
    'data.csv',
    expect.stringMatching(/\.png$/),
  ]);
  expect([...(saveAs.mock.calls[0]![1] as Uint8Array)]).toEqual([...csv]);
});

it('a PDF save step the user cancels does not read as done, and an attach step names the file', async () => {
  const fixture = await PdfDocument.open(
    await imagesToPdf([{ width: 20, height: 10, rgba: new Uint8Array(800).fill(120) }]),
  );
  addAttachment(fixture, 'a.txt', new TextEncoder().encode('a'), '', 'text/plain');
  const bytes = fixture.save();
  fixture.dispose();
  const saveAs = vi.fn<Platform['saveAs']>().mockResolvedValue({ ok: false, cancelled: true });
  setPlatform({ saveAs, openFiles: vi.fn(), openExternal: vi.fn() });
  agent = await openAgent(bytes, {
    readAttachment: async () => ({
      ok: true,
      value: { name: 'data.csv', bytes: new TextEncoder().encode('a,b\n') },
    }),
  });
  const replies = await send(
    agent,
    'cancel',
    [
      call('pdf_extract', { what: 'attachment', name: 'a.txt' }),
      call('pdf_extract', { what: 'images', pages: [1] }),
      call('pdf_attachment_add', { attachment: 0 }),
      call('pdf_attachment_add', { attachment: 0, name: 'b.csv' }),
    ],
    { attachmentIds: ['a1'] },
  );
  expect(replies.map((reply) => reply.ok && reply.value.summary)).toEqual([
    'Did not save the attached file “a.txt”',
    'Saved no images on page 1',
    'Attached the file “data.csv”',
    'Attached the file “b.csv”',
  ]);
});

it('PDF agent attaches a file to a large PDF in the worker, with its description', async () => {
  stubPdfiumWorker();
  const fixture = await PdfDocument.open(await textPdf());
  addAttachment(fixture, 'data.bin', new Uint8Array(randomBytes(600_000)));
  const large = fixture.save();
  fixture.dispose();
  agent = await openAgent(large, {
    readAttachment: async () => ({
      ok: true,
      value: { name: 'data.csv', bytes: new TextEncoder().encode('a,b\n') },
    }),
  });
  const input = { attachment: 0, description: 'Sales' };
  const [added] = await send(agent, 'attach', [call('pdf_attachment_add', input)], {
    attachmentIds: ['a1'],
  });
  expect(added).toMatchObject({ ok: true, value: { mutated: true } });
  expect(FakePdfiumWorker.did).toEqual(['edit']);
  expect(await saved(listAttachments)).toContainEqual(
    expect.objectContaining({ name: 'data.csv', description: 'Sales' }),
  );
  vi.unstubAllGlobals();
});

it('PDF agent removes metadata and compresses through the Protect and Compress commands', async () => {
  agent = await openAgent(await textPdf());
  const remove = vi.spyOn(protectActions, 'removeMetadata');
  await send(agent, 'title', [
    call('pdf_metadata_set', { title: 'Secret', authors: [{ name: 'Ada' }] }),
  ]);
  const [removed] = await send(agent, 'remove', [call('pdf_metadata_remove')]);
  expect(removed).toMatchObject({ ok: true, value: { mutated: true } });
  expect(remove).toHaveBeenCalledTimes(1);
  expect(await saved((doc) => readMetadata(doc))).toMatchObject({ title: '', author: '' });
  expect(await agent.undoRun({ runId: 'remove' })).toEqual({ ok: true, value: 'undone' });
  expect(await saved((doc) => readMetadata(doc).title)).toBe('Secret');

  const [compressed, invalid] = await send(agent, 'compress', [
    call('pdf_compress', { quality: 'low', removeMetadata: true }),
    call('pdf_compress', { quality: 'tiny' }),
  ]);
  expect(compressed).toMatchObject({ ok: true });
  expect(invalid).toMatchObject({ ok: false, code: 'invalid' });
  expect(await saved((doc) => readMetadata(doc).title)).toBe('');
  expect(historyStore.getState().past.at(-1)!.run).toBe('compress');
  expect(await agent.undoRun({ runId: 'compress' })).toEqual({ ok: true, value: 'undone' });
  expect(await saved((doc) => readMetadata(doc).title)).toBe('Secret');
  // a long compression reports each page, which keeps the tool call alive
  const progress: unknown[] = [];
  await agent.inspect({});
  await agent.beginRun({ runId: 'progress', attachmentIds: [] });
  const reply = await agent.execute(
    { runId: 'progress', call: call('pdf_compress', { quality: 'medium' }) },
    { onProgress: (report) => progress.push(report) },
  );
  await agent.endRun({ runId: 'progress' });
  expect(reply).toMatchObject({ ok: true });
  expect(progress).toEqual([
    { done: 1, total: 2 },
    { done: 2, total: 2 },
  ]);
});
