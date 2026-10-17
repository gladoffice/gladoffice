// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import type { PdfAgentSurface } from '@/app/ai/agent-surface';
import { bookmarkActions } from '@/app/navigation/bookmark-actions';
import { protectActions } from '@/app/protect/protectActions';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { readBookmarks } from '@/engine/pdfium/bookmarks';
import { readMetadata } from '@/engine/pdfium/metadata';
import { call, openAgent, saved, send, textPdf } from './helpers/agent-ops';

let agent: PdfAgentSurface | undefined;
afterEach(() => {
  agent?.dispose();
  agent = undefined;
  useDocumentStore.getState().close();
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

it('PDF agent removes metadata and compresses through the Protect and Compress commands', async () => {
  agent = await openAgent(await textPdf());
  const remove = vi.spyOn(protectActions, 'removeMetadata');
  await send(agent, 'title', [
    call('pdf_metadata_set', { values: { title: 'Secret', author: 'Ada' } }),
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
  expect(useHistoryStore.getState().past.at(-1)!.run).toBe('compress');
  expect(await agent.undoRun({ runId: 'compress' })).toEqual({ ok: true, value: 'undone' });
  expect(await saved((doc) => readMetadata(doc).title)).toBe('Secret');
  // a long compression reports each page, which keeps the tool call alive
  const progress: unknown[] = [];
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
