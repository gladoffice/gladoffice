// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import type { OfficeFile } from '@gladoffice/platform';
import { SAVE_THROUGH_WORKSPACE } from '@gladoffice/platform/agent-surface';
import { makeFixture } from '../engine/helpers/fixtures';
import { addDisplayedText, numberedPages } from '../engine/helpers/page-tools';
import {
  createPdfAgentSurface,
  pdfAgentToolDefs,
  pdfSelection,
  type PdfAgentSurface,
} from '@/app/ai/agent-surface';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { pageActions } from '@/app/document/pageActions';
import { redoDocumentOp, undoDocumentOp } from '@/app/document/runDocumentOp';
import {
  attachToCurrentDocument,
  currentDocumentBytes,
  detachEditor,
  editorStore,
} from '@/app/editor/editorSession';
import { readPage } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { readAnnotations } from '@/engine/pdfium/annots';
import { annotationStore } from '@/app/stores/annotationStore';
import { changeLanguage } from '@/app/i18n.svelte';
import { pdfToolSummary } from '@/app/ai/summaries';

let surface: PdfAgentSurface | undefined;
afterEach(() => {
  surface?.dispose();
  surface = undefined;
  detachEditor();
  documentStore.getState().close();
  vi.restoreAllMocks();
});

async function setup(
  options: { bytes?: Uint8Array; openOutput?: (file: OfficeFile) => void } = {},
) {
  let bytes = options.bytes;
  if (!bytes) {
    const fixture = await PdfDocument.open(await makeFixture('two-pages'));
    addDisplayedText(fixture, 0, 'Page one', 40, 100);
    addDisplayedText(fixture, 1, 'Page two', 40, 100);
    bytes = fixture.save();
    fixture.dispose();
  }
  await documentStore.getState().openBytes({ name: 'source.pdf', bytes });
  surface = createPdfAgentSurface(options.openOutput ? { openOutput: options.openOutput } : {});
  return surface;
}
const call = (name: string, input: Record<string, unknown> = {}) => ({ id: name, name, input });
/** One Send: begin, the tool calls in order, end. */
async function run(
  agent: PdfAgentSurface,
  runId: string,
  calls: ReturnType<typeof call>[],
  selectionId?: string,
) {
  await agent.inspect({});
  expect(
    await agent.beginRun({ runId, attachmentIds: [], ...(selectionId ? { selectionId } : {}) }),
  ).toEqual({ ok: true, value: null });
  const replies = [];
  for (const item of calls) replies.push(await agent.execute({ runId, call: item }));
  await agent.endRun({ runId });
  return replies;
}
const rotations = () => documentStore.getState().pages.map((page) => page.rotation);
const rotate = (page = 1, quarterTurns = 1) =>
  call('pdf_pages_rotate', { pages: [page], quarterTurns });

it('PDF agent reads and mutates real documents through the manual operations', async () => {
  const agent = await setup();
  const context = await agent.inspect({});
  expect(context.ok && context.value.document).toContain('Page one');
  const [read, rotated] = await run(agent, 'run', [
    call('pdf_read_pages', { pages: [2] }),
    rotate(),
  ]);
  expect(read).toMatchObject({ ok: true });
  expect(read!.ok && read!.value.output).toContain('Page two');
  expect(rotated).toMatchObject({ ok: true, value: { mutated: true } });
  expect(historyStore.getState().past.map((entry) => entry.run)).toEqual(['run']);
  expect(documentStore.getState().dirty).toBe(true);
  const reopened = await PdfDocument.open(documentStore.getState().file!.bytes);
  try {
    expect(reopened.pageInfo(0).rotation).toBe(1);
    expect(extractPageText(reopened, 0)).toContain('Page one');
  } finally {
    reopened.dispose();
  }
});

it('PDF agent selection runs offer only the captured selection tools', async () => {
  const agent = await setup();
  const selectionId = agent.captureSelection(pdfSelection('Page one', [1]))!;
  const context = await agent.inspect({ selectionId });
  expect(context.ok && context.value.document).toBe('Page one');
  expect(context.ok && context.value.manifest.tools.map((tool) => tool.name)).toEqual([
    'pdf_read_selection',
    'pdf_replace_selection',
    'pdf_redact_selection',
  ]);
  const [read, pageWide, readPages] = await run(
    agent,
    'selection',
    [call('pdf_read_selection'), rotate(), call('pdf_read_pages', { pages: [1] })],
    selectionId,
  );
  expect(read).toMatchObject({ ok: true, value: { output: 'Page one' } });
  expect(pageWide).toMatchObject({ ok: false, code: 'unsupported' });
  expect(readPages).toMatchObject({ ok: false, code: 'unsupported' });
  expect(historyStore.getState().past).toHaveLength(0);
});

it('PDF agent refuses invalid input and tools outside the catalog without a change', async () => {
  const agent = await setup();
  const before = documentStore.getState().file!.bytes;
  const replies = await run(agent, 'run', [
    rotate(9),
    call('pdf_pages_rotate', { pages: [1], quarterTurns: 1, extra: true }),
    call('pdf_pages_reorder', { order: [1] }),
    call('pdf_pages_delete', { pages: [1, 2] }),
    call('pdf_metadata_set', { title: 7 }),
    call('pdf_save', {}),
  ]);
  expect(replies.slice(0, 5).map((reply) => !reply.ok && reply.code)).toEqual([
    'invalid',
    'invalid',
    'invalid',
    'invalid',
    'invalid',
  ]);
  expect(replies[5]).toMatchObject({ ok: false, code: 'unsupported' });
  expect(documentStore.getState().file!.bytes).toBe(before);
  expect(historyStore.getState().past).toHaveLength(0);
});

it('PDF agent run undoes as one step while it is the latest change', async () => {
  const agent = await setup();
  await run(agent, 'run', [rotate(), call('pdf_pages_reverse')]);
  expect(rotations()).toEqual([0, 1]);
  expect(historyStore.getState().past).toHaveLength(2);
  expect(await agent.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'undone' });
  expect(rotations()).toEqual([0, 0]);
  expect(extractPageText(documentStore.getState().doc!, 0)).toContain('Page one');
  expect(historyStore.getState().past).toHaveLength(0);
  expect(await agent.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'gone' });
  // Redo brings the run back, one tool edit at a time.
  expect(await redoDocumentOp()).toBe(true);
  expect(await redoDocumentOp()).toBe(true);
  expect(rotations()).toEqual([0, 1]);
  expect(await agent.undoRun({ runId: 'unknown' })).toEqual({ ok: true, value: 'gone' });
});

it('PDF agent Undo run answers not-latest after a later manual edit and Undo works in order', async () => {
  const agent = await setup();
  await run(agent, 'run', [rotate()]);
  expect(await pageActions.rotate([1], 2)).toBe(true);
  expect(rotations()).toEqual([1, 2]);
  expect(await agent.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'not-latest' });
  expect(rotations()).toEqual([1, 2]);
  expect(await undoDocumentOp()).toBe(true);
  expect(rotations()).toEqual([1, 0]);
  expect(await undoDocumentOp()).toBe(true);
  expect(rotations()).toEqual([0, 0]);
});

it('PDF agent Undo run answers not-latest when a manual edit came between two edits of the same run', async () => {
  // pdf-agent.md, Undo run: the run's entries are not one unbroken block
  const agent = await setup();
  await agent.inspect({});
  expect(await agent.beginRun({ runId: 'run', attachmentIds: [] })).toEqual({
    ok: true,
    value: null,
  });
  expect(await agent.execute({ runId: 'run', call: rotate(1) })).toMatchObject({ ok: true });
  expect(await pageActions.rotate([1], 2)).toBe(true);
  await agent.execute({ runId: 'run', call: call('pdf_pages_list', { pages: [1, 2] }) });
  expect(await agent.execute({ runId: 'run', call: rotate(1, 2) })).toMatchObject({ ok: true });
  await agent.endRun({ runId: 'run' });
  expect(historyStore.getState().past.map((entry) => entry.run)).toEqual(['run', undefined, 'run']);
  expect(rotations()).toEqual([3, 2]);
  expect(await agent.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'not-latest' });
  // nothing changed: the manual rotation of page 2 and both agent edits stay
  expect(rotations()).toEqual([3, 2]);
  expect(historyStore.getState().past).toHaveLength(3);
});

it('PDF agent Undo run answers not-latest after text typed in edit mode', async () => {
  const agent = await setup();
  await run(agent, 'run', [rotate(2)]);
  await attachToCurrentDocument();
  const target = readPage(editorStore, 0).runs.find((item) => item.text.includes('Page one'))!;
  editorStore.dispatch(
    new EditTextCommand({ pageIndex: 0, runId: target.id, nextText: 'Page uno' }),
  );
  expect(await agent.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'not-latest' });
  expect(rotations()).toEqual([0, 1]);
});

it('PDF agent Undo run still works after the document is saved', async () => {
  const agent = await setup();
  await run(agent, 'run', [rotate()]);
  // The mount adopts the saved bytes after a clean save (src/web/index.ts).
  const state = documentStore.getState();
  expect(await state.replaceBytes(state.file!.bytes)).not.toBeNull();
  documentStore.getState().setDirty(false);
  expect(await agent.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'undone' });
  expect(rotations()).toEqual([0, 0]);
});

it('PDF agent runs a hundred runs in one tab without reaching a limit', async () => {
  const agent = await setup();
  for (let index = 1; index <= 100; index++) {
    const [reply] = await run(agent, `run-${index}`, [rotate()]);
    expect(reply).toMatchObject({ ok: true, value: { mutated: true } });
  }
  expect(rotations()).toEqual([0, 0]);
  expect(await agent.undoRun({ runId: 'run-50' })).toEqual({ ok: true, value: 'not-latest' });
  expect(await agent.undoRun({ runId: 'run-100' })).toEqual({ ok: true, value: 'undone' });
  expect(await agent.undoRun({ runId: 'run-99' })).toEqual({ ok: true, value: 'undone' });
  expect(rotations()).toEqual([2, 0]);
  // Older records are forgotten instead of blocking new runs.
  expect(await agent.undoRun({ runId: 'run-1' })).toEqual({ ok: true, value: 'gone' });
  const [next] = await run(agent, 'run-101', [rotate()]);
  expect(next).toMatchObject({ ok: true, value: { mutated: true } });
});

it('PDF agent output opens a background tab and leaves the source unchanged', async () => {
  const openOutput = vi.fn<(file: OfficeFile) => void>();
  const agent = await setup({ bytes: await numberedPages(4), openOutput });
  const before = documentStore.getState().file!.bytes;
  const replies = await run(agent, 'run', [
    call('pdf_pages_nup', { perSheet: 2, direction: 'horizontal', separator: false }),
    call('pdf_pages_split_grid', { count: 2 }),
  ]);
  for (const reply of replies) expect(reply).toMatchObject({ ok: true });
  expect(replies.some((reply) => reply.ok && reply.value.mutated)).toBe(false);
  expect(openOutput).toHaveBeenCalledTimes(2);
  for (const [file] of openOutput.mock.calls) {
    expect(file.mimeType).toBe('application/pdf');
    const derived = await PdfDocument.open(file.bytes);
    expect(derived.pageCount).toBeGreaterThan(0);
    derived.dispose();
  }
  expect(documentStore.getState().file!.bytes).toBe(before);
  expect(await agent.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'gone' });
  // Without an output host the tools are not offered.
  surface!.dispose();
  surface = createPdfAgentSurface();
  const context = await surface.inspect({});
  expect(context.ok && context.value.manifest.tools.map((tool) => tool.name)).not.toContain(
    'pdf_pages_nup',
  );
});

it('PDF agent stops a run when the source is replaced', async () => {
  const agent = await setup();
  await agent.inspect({});
  expect(await agent.beginRun({ runId: 'run', attachmentIds: [] })).toEqual({
    ok: true,
    value: null,
  });
  await documentStore.getState().openBytes({ name: 'other.pdf', bytes: await numberedPages(2) });
  expect(await agent.execute({ runId: 'run', call: rotate() })).toMatchObject({
    ok: false,
    code: 'stale',
  });
  expect(historyStore.getState().past).toHaveLength(0);
  expect(documentStore.getState().dirty).toBe(false);
});

function editText(find: string, nextText: string) {
  const target = readPage(editorStore, 0).runs.find((item) => item.text.includes(find))!;
  editorStore.dispatch(new EditTextCommand({ pageIndex: 0, runId: target.id, nextText }));
}

it('PDF agent preserves manual text entered during an asynchronous AI replacement', async () => {
  const agent = await setup({ bytes: await makeFixture('text') });
  await attachToCurrentDocument();
  await agent.inspect({});
  await agent.beginRun({ runId: 'run', attachmentIds: [] });
  let reached!: () => void;
  const opened = new Promise<void>((resolve) => {
    reached = resolve;
  });
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  const nativeOpen = PdfDocument.open;
  let gated = false;
  // Keep the real PDF open/edit/save path, delaying only its asynchronous boundary.
  vi.spyOn(PdfDocument, 'open').mockImplementation(async (...args) => {
    const document = await nativeOpen(...args);
    if (!gated) {
      gated = true;
      reached();
      await waiting;
    }
    return document;
  });
  const pending = agent.execute({
    runId: 'run',
    call: call('pdf_text_replace', { page: 1, find: 'One True', replacement: 'AI EDIT' }),
  });
  await opened;
  editText('Hello', 'LATER MANUAL EDIT One True Doc');
  release();
  expect(await pending).toMatchObject({ ok: false, code: 'stale' });
  expect(historyStore.getState().past).toHaveLength(0);
  const saved = await PdfDocument.open((await currentDocumentBytes())!);
  try {
    expect(extractPageText(saved, 0)).toContain('LATER MANUAL EDIT One True Doc');
  } finally {
    saved.dispose();
  }
  editorStore.undo();
  expect(extractPageText(documentStore.getState().doc!, 0)).toContain('Hello One True Doc');
});

it('PDF captured selection refuses another matching run after manual edits', async () => {
  const fixture = await PdfDocument.open(await makeFixture('text'));
  addDisplayedText(fixture, 0, 'Another paragraph', 40, 300);
  const bytes = fixture.save();
  fixture.dispose();
  const agent = await setup({ bytes });
  await attachToCurrentDocument();
  const selectionId = agent.captureSelection(pdfSelection('One True', [1]))!;
  await agent.inspect({});
  await agent.beginRun({ runId: 'run', selectionId, attachmentIds: [] });
  editText('One True', 'Hello ORIGINAL EDIT PDF');
  editText('Another paragraph', 'Another One True paragraph');
  expect(await agent.inspect({ selectionId })).toMatchObject({ ok: false, code: 'stale' });
  expect(await agent.execute({ runId: 'run', call: call('pdf_read_selection') })).toMatchObject({
    ok: false,
    code: 'stale',
  });
  expect(
    await agent.execute({
      runId: 'run',
      call: call('pdf_replace_selection', { replacement: 'AI WRONG TARGET' }),
    }),
  ).toMatchObject({ ok: false, code: 'stale' });
  const saved = await PdfDocument.open((await currentDocumentBytes())!);
  try {
    const text = extractPageText(saved, 0);
    expect(text).toContain('Hello ORIGINAL EDIT PDF');
    expect(text).toContain('Another One True paragraph');
    expect(text).not.toContain('AI WRONG TARGET');
  } finally {
    saved.dispose();
  }
  expect(historyStore.getState().past).toHaveLength(0);
});

it('PDF captured selection follows its own successful replacements', async () => {
  const agent = await setup({ bytes: await makeFixture('text') });
  const selectionId = agent.captureSelection(pdfSelection('One True', [1]))!;
  const replies = await run(
    agent,
    'run',
    [
      call('pdf_replace_selection', { replacement: 'FIRST' }),
      call('pdf_replace_selection', { replacement: 'SECOND' }),
    ],
    selectionId,
  );
  expect(replies).toMatchObject([
    { ok: true, value: { mutated: true } },
    { ok: true, value: { mutated: true } },
  ]);
  expect(extractPageText(documentStore.getState().doc!, 0)).toContain('Hello SECOND Doc');
});

it('PDF agent marks page deletion, redaction, flattening and compression for the dock to confirm', async () => {
  const agent = await setup();
  await agent.inspect({});
  await agent.beginRun({ runId: 'assess', attachmentIds: [] });
  const assess = (name: string, input: Record<string, unknown> = {}) =>
    agent.assess!({ runId: 'assess', call: call(name, input) });
  expect(await assess('pdf_pages_delete', { pages: [1, 1, 2] })).toEqual({
    ok: true,
    value: { kind: 'delete-pages', count: 2, name: '1, 2' },
  });
  expect(await assess('pdf_redact_text', { page: 1, find: 'Page one' })).toEqual({
    ok: true,
    value: { kind: 'redact', count: 1, name: '“Page one”' },
  });
  expect(await assess('pdf_compress')).toEqual({ ok: true, value: { kind: 'compress' } });
  expect(await assess('pdf_fields_flatten')).toEqual({ ok: true, value: { kind: 'flatten-form' } });
  // rotating is undone with the run: nothing to confirm; assessing changed nothing
  expect(await assess('pdf_pages_rotate', { pages: [1], quarterTurns: 1 })).toEqual({
    ok: true,
    value: null,
  });
  expect(documentStore.getState().pages).toHaveLength(2);
  expect(historyStore.getState().past).toHaveLength(0);
  await agent.endRun({ runId: 'assess' });
});

it('the PDF guide spells out what the compact tools leave out; inputs are still checked in full', async () => {
  const agent = await setup();
  const context = await agent.inspect({});
  if (!context.ok) throw new Error(context.message);
  const { tools, systemPrompt } = context.value.manifest;
  expect(systemPrompt).toContain('read that topic with guide');
  expect(tools[0]!.name).toBe('guide');
  const shape = tools.find((tool) => tool.name === 'pdf_shape_add')!;
  expect(shape.description).toContain('Fields and rules: guide markup.');
  const [guide, unknown, bad] = await run(agent, 'run', [
    call('guide', { topic: 'markup' }),
    call('guide', { topic: 'markups' }),
    call('pdf_shape_add', { page: 1, shape: 'rect' }),
  ]);
  expect(guide!.ok && guide!.value.output).toContain('pdf_shape_add: ');
  expect(unknown!.ok && unknown!.value).toMatchObject({ isError: true });
  expect(unknown!.ok && unknown!.value.output).toContain('did you mean "markup"');
  expect(bad).toMatchObject({ ok: false, code: 'invalid' });
  expect(historyStore.getState().past).toEqual([]);
});

it('the PDF prompt cites pages with a language-neutral example label', async () => {
  // docs/spec/pdf-agent.md, Prompt: the label follows the user's language
  const agent = await setup();
  const context = await agent.inspect({});
  if (!context.ok) throw new Error(context.message);
  const { systemPrompt } = context.value.manifest;
  expect(systemPrompt).toContain('[page 3](pagenav://3)');
  // the editor prompt sends saving and exporting to the workspace tools
  expect(systemPrompt).toContain(SAVE_THROUGH_WORKSPACE);
  expect(systemPrompt).not.toContain('Never save, export');
  expect(systemPrompt).toContain('Never claim unperformed edits.');
  expect(systemPrompt).toContain("the user's language");
  // an example in one language makes answers in another language copy it
  expect(systemPrompt).not.toMatch(/[\u3000-\u9fff]/);
});

it('the PDF manifest stays within its byte budget', async () => {
  // every optional tool offered: the largest PDF catalog (docs/spec/agent-editors.md)
  await setup();
  surface?.dispose();
  surface = createPdfAgentSurface({
    openOutput: vi.fn(),
    readAttachment: vi.fn(),
  });
  const context = await surface.inspect({});
  if (!context.ok) throw new Error(context.message);
  const { manifest } = context.value;
  const bytes = new TextEncoder().encode(JSON.stringify(manifest)).length;
  // 23.7 KB (35.2 KB before the guide, 2026-10-17); 26.0 KB with the nine object, link,
  // annotation and area-redaction tools of 2026-12-01, the page tools and pdf_redact_text
  // guided and the guided tools' first sentences short; 26.6 KB with picture_search and
  // svg_asset_search and the inserts' name and asset (2026-12-04, agent-editors.md), kept brief;
  // 26.8 KB with picture_search's kinds and type, which the spec names (review r6); 28.5 KB:
  // parity-media added 4 PDF agent tools and new fields on 6 more, required by the AI-parity
  // rule, their first sentences short (owner decision 2026-12-09, option A)
  expect(bytes).toBeLessThanOrEqual(28_600);
});

it('PDF agent context of a long PDF gives the page count and says which pages are left out', async () => {
  const agent = await setup({ bytes: await numberedPages(25) });
  const context = await agent.inspect({});
  if (!context.ok) throw new Error(context.message);
  const document = JSON.parse(context.value.document) as {
    pageCount: number;
    pages: { page: number }[];
    notIncluded: string;
  };
  expect(document.pageCount).toBe(25);
  expect(document.pages.map((page) => page.page)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(document.notIncluded).toBe(
    'Pages 9–25 are not included here; read them with pdf_read_pages.',
  );
  // a short PDF has nothing left out
  surface?.dispose();
  documentStore.getState().close();
  const short = await setup();
  const shortContext = await short.inspect({});
  expect(shortContext.ok && JSON.parse(shortContext.value.document)).toMatchObject({
    pageCount: 2,
  });
  expect(shortContext.ok && shortContext.value.document).not.toContain('notIncluded');
});

it('PDF agent refuses a page outside the document naming the page count', async () => {
  const agent = await setup();
  const [read, rotated, note] = await run(agent, 'run', [
    call('pdf_read_pages', { pages: [9] }),
    rotate(5),
    call('pdf_notes_add', {
      page: 4,
      rect: { left: 1, bottom: 1, right: 20, top: 20 },
      contents: 'x',
    }),
  ]);
  for (const reply of [read, rotated, note])
    expect(reply).toMatchObject({
      ok: false,
      code: 'invalid',
      message: expect.stringContaining('The PDF has 2 pages'),
    });
});

it('PDF agent tool results carry short summaries of what they did', async () => {
  const agent = await setup({ bytes: await numberedPages(10) });
  const replies = await run(agent, 'run', [
    call('pdf_read_pages', { pages: [1, 2, 3] }),
    call('pdf_pages_rotate', { pages: [2], quarterTurns: 1 }),
    call('pdf_pages_delete', { pages: [9, 1] }),
    call('pdf_notes_add', {
      page: 1,
      rect: { left: 1, bottom: 1, right: 20, top: 20 },
      contents: 'Check',
    }),
  ]);
  expect(replies.map((reply) => reply.ok && reply.value.summary)).toEqual([
    'Read pages 1, 2, 3',
    'Rotated page 2',
    'Deleted pages 1, 9',
    'Added a note on page 1',
  ]);
});

it('every PDF assistant tool has a step summary, never its raw name', () => {
  const raw = pdfAgentToolDefs()
    .map((tool) => tool.name)
    .filter((name) => pdfToolSummary(name, {}) === name);
  expect(raw).toEqual([]);
  expect(pdfToolSummary('pdf_attachment_remove', { name: 'data.csv' })).toBe(
    'Removed the attached file “data.csv”',
  );
  expect(pdfToolSummary('pdf_extract', { what: 'images', pages: [2] })).toBe(
    'Saved the images on page 2',
  );
  expect(pdfToolSummary('pdf_extract', { what: 'attachment', name: 'a.txt' })).toBe(
    'Saved the attached file “a.txt”',
  );
  expect(pdfToolSummary('pdf_pages_replace', { pages: [1, 3] })).toBe('Replaced pages 1, 3');
});

it('PDF step summaries follow the interface language with one-based pages', async () => {
  expect(pdfToolSummary('pdf_pages_insert_file', { after: 0 })).toBe('Inserted pages at the start');
  expect(pdfToolSummary('render', { pages: [3] })).toBe('Rendered page 3');
  expect(pdfToolSummary('guide', {})).toBe('Read the PDF guide');
  await changeLanguage('fr');
  try {
    const rotated = pdfToolSummary('pdf_pages_rotate', { pages: [3] });
    expect(rotated).not.toBe('Rotated page 3');
    expect(rotated).toContain('3');
    expect(pdfToolSummary('pdf_notes_add', { page: 2 })).not.toContain('Added a note');
  } finally {
    await changeLanguage('en');
  }
});

it('PDF agent confirmations name the deleted pages and the redacted phrases', async () => {
  const agent = await setup();
  await agent.inspect({});
  await agent.beginRun({ runId: 'assess', attachmentIds: [] });
  const assess = (name: string, input: Record<string, unknown> = {}) =>
    agent.assess!({ runId: 'assess', call: call(name, input) });
  expect(await assess('pdf_pages_delete', { pages: [5, 4] })).toEqual({
    ok: true,
    value: { kind: 'delete-pages', count: 2, name: '4, 5' },
  });
  expect(
    await assess('pdf_redact_text', {
      targets: [
        { page: 1, find: 'phone number' },
        { page: 2, find: 'phone number' },
      ],
    }),
  ).toEqual({ ok: true, value: { kind: 'redact', count: 2, name: '“phone number”' } });
  await agent.endRun({ runId: 'assess' });
});

it('PDF agent selection summary is a short label, not the text again', async () => {
  const agent = await setup();
  const long = `Page one ${'word '.repeat(60)}`;
  const selectionId = agent.captureSelection(pdfSelection(long, [1]))!;
  const context = await agent.inspect({ selectionId });
  if (!context.ok) throw new Error(context.message);
  expect(context.value.document).toBe(long);
  const summary = context.value.selection!.summary;
  expect(summary.startsWith(`Page 1, ${long.length} characters: “Page one word`)).toBe(true);
  expect(summary.length).toBeLessThan(120);
});

it('PDF agent notes carry the author name or AI', async () => {
  const agent = await setup();
  const author = annotationStore.getState().author;
  const note = (contents: string) =>
    call('pdf_notes_add', { page: 1, rect: { left: 1, bottom: 1, right: 20, top: 20 }, contents });
  try {
    annotationStore.getState().setAuthor('');
    await run(agent, 'first', [note('One')]);
    annotationStore.getState().setAuthor('Tom');
    await run(agent, 'second', [note('Two')]);
    const notes = readAnnotations(documentStore.getState().doc!, 0);
    expect(notes.map((item) => [item.contents, item.author])).toEqual([
      ['One', 'AI'],
      ['Two', 'Tom'],
    ]);
  } finally {
    annotationStore.getState().setAuthor(author);
  }
});
