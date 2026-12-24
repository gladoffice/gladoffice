// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import type { PdfAgentSurface } from '@/app/ai/agent-surface';
import { protectActions } from '@/app/protect/protectActions';
import { documentStore } from '@/app/stores/documentStore';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { historyStore } from '@/app/stores/historyStore';
import { listRedactions } from '@/engine/pdfium/redact';
import { createField, FIELD } from '@/engine/pdfium/forms';
import { writeMetadata } from '@/engine/pdfium/metadata';
import { extractPageText } from '@/engine/pdfium/text';
import { searchPage } from '@/engine/pdfium/textsel';
import { createSelfSignedId, signDocument } from '@/engine/sign';
import { call, openAgent, saved, send, textPdf } from './helpers/agent-ops';

let agent: PdfAgentSurface | undefined;
afterEach(() => {
  agent?.dispose();
  agent = undefined;
  documentStore.getState().close();
});

/** The native box around `text` on a zero-based page, padded by 2 points. */
function around(page: number, text: string) {
  const [hit] = searchPage(documentStore.getState().doc!, page, text);
  const boxes = hit!.rects;
  return {
    left: Math.min(...boxes.map((box) => box.left)) - 2,
    bottom: Math.min(...boxes.map((box) => box.bottom)) - 2,
    right: Math.max(...boxes.map((box) => box.right)) + 2,
    top: Math.max(...boxes.map((box) => box.top)) + 2,
  };
}
const text = (page: number) => saved((doc) => extractPageText(doc, page));
const runs = () => historyStore.getState().past.map((entry) => entry.run);

it('PDF agent redacts areas through the redaction commands in one history entry', async () => {
  agent = await openAgent(await textPdf([[0, 'Keep this']]));
  const area = around(0, 'Page one');
  await agent.inspect({});
  await agent.beginRun({ runId: 'assess', attachmentIds: [] });
  expect(
    await agent.assess!({
      runId: 'assess',
      call: call('pdf_redact_area', {
        areas: [
          { page: 1, rect: area },
          { page: 2, rect: area },
        ],
      }),
    }),
  ).toEqual({ ok: true, value: { kind: 'redact', count: 2, name: 'pages 1, 2' } });
  await agent.endRun({ runId: 'assess' });
  const [redacted] = await send(agent, 'redact', [
    call('pdf_redact_area', { areas: [{ page: 1, rect: area }] }),
  ]);
  expect(redacted).toMatchObject({ ok: true, value: { mutated: true } });
  expect(await text(0)).not.toContain('Page one');
  expect(await text(0)).toContain('Keep this');
  expect(await text(1)).toContain('Page two');
  expect(await saved((doc) => listRedactions(doc))).toEqual([]);
  expect(runs()).toEqual(['redact']);
  expect(await agent.undoRun({ runId: 'redact' })).toEqual({ ok: true, value: 'undone' });
  expect(await text(0)).toContain('Page one');
});

it('PDF agent redacts rectangles on any pages, at most 50, in one history entry', async () => {
  agent = await openAgent(await textPdf([[1, 'Keep this']]));
  const one = around(0, 'Page one');
  const two = around(1, 'Page two');
  const tooMany = Array.from({ length: 51 }, () => ({ page: 1, rect: one }));
  const before = documentStore.getState().file!.bytes;
  const [refused] = await send(agent, 'many', [call('pdf_redact_area', { areas: tooMany })]);
  expect(refused).toMatchObject({ ok: false });
  expect(documentStore.getState().file!.bytes).toBe(before);

  const [redacted] = await send(agent, 'redact', [
    call('pdf_redact_area', {
      areas: [
        { page: 1, rect: { ...one, right: (one.left + one.right) / 2 } },
        { page: 1, rect: { ...one, left: (one.left + one.right) / 2 } },
        { page: 2, rect: two },
      ],
    }),
  ]);
  expect(redacted).toMatchObject({ ok: true, value: { mutated: true } });
  expect(await text(0)).not.toMatch(/Page|one/);
  expect(await text(1)).not.toContain('Page two');
  expect(await text(1)).toContain('Keep this');
  expect(await saved((doc) => listRedactions(doc))).toEqual([]);
  expect(runs()).toEqual(['redact']);
  expect(await agent.undoRun({ runId: 'redact' })).toEqual({ ok: true, value: 'undone' });
  expect(await text(0)).toContain('Page one');
  expect(await text(1)).toContain('Page two');
});

it("PDF agent applies the user's pending redaction marks and refuses when there are none", async () => {
  agent = await openAgent(await textPdf());
  const [none] = await send(agent, 'none', [call('pdf_redactions_apply')]);
  expect(none).toMatchObject({ ok: false, code: 'invalid' });
  expect(await protectActions.markArea(1, around(1, 'Page two'))).toBe(true);
  await agent.inspect({});
  await agent.beginRun({ runId: 'assess', attachmentIds: [] });
  expect(await agent.assess!({ runId: 'assess', call: call('pdf_redactions_apply') })).toEqual({
    ok: true,
    value: { kind: 'redact' },
  });
  await agent.endRun({ runId: 'assess' });
  const [applied] = await send(agent, 'apply', [call('pdf_redactions_apply')]);
  expect(applied).toMatchObject({ ok: true, value: { mutated: true } });
  expect(await text(1)).not.toContain('Page two');
  expect(await text(0)).toContain('Page one');
  expect(await saved((doc) => listRedactions(doc))).toEqual([]);
  expect(runs()).toEqual([undefined, 'apply']);
  // text redaction is possible again once the marks are applied
  const [phrase] = await send(agent, 'phrase', [call('pdf_redact_text', { page: 1, find: 'one' })]);
  expect(phrase).toMatchObject({ ok: true, value: { mutated: true } });
});

it('PDF agent area redaction refuses pending marks and a signed source', async () => {
  agent = await openAgent(await textPdf());
  const area = around(0, 'Page one');
  expect(await protectActions.markArea(1, around(1, 'Page two'))).toBe(true);
  const before = documentStore.getState().file!.bytes;
  const [pending] = await send(agent, 'pending', [
    call('pdf_redact_area', { areas: [{ page: 1, rect: area }] }),
  ]);
  expect(pending).toMatchObject({ ok: false, code: 'invalid' });
  expect(!pending!.ok && pending!.message).toMatch(/pdf_redactions_apply/);
  expect(documentStore.getState().file!.bytes).toBe(before);
  agent.dispose();
  documentStore.getState().close();

  const { id } = await createSelfSignedId({ name: 'Agent Test', password: 'test', days: 1 });
  agent = await openAgent(await signDocument(await makeFixture('text'), { id, pageIndex: 0 }));
  const signed = documentStore.getState().file;
  const replies = await send(agent, 'signed', [
    call('pdf_redact_area', {
      areas: [{ page: 1, rect: { left: 0, bottom: 0, right: 50, top: 50 } }],
    }),
    call('pdf_redactions_apply'),
  ]);
  for (const reply of replies) {
    expect(reply).toMatchObject({ ok: false, code: 'unsupported' });
    expect(!reply.ok && reply.message).toMatch(/signed PDF/);
  }
  expect(documentStore.getState().file).toBe(signed);
});

it('PDF agent refuses metadata removal on a signed source', async () => {
  const { id } = await createSelfSignedId({ name: 'Agent Test', password: 'test', days: 1 });
  agent = await openAgent(await signDocument(await makeFixture('text'), { id, pageIndex: 0 }));
  const signed = documentStore.getState().file;
  const replies = await send(agent, 'metadata', [
    call('pdf_metadata_remove'),
    call('pdf_compress', { quality: 'high', removeMetadata: true }),
  ]);
  for (const reply of replies) {
    expect(reply).toMatchObject({ ok: false, code: 'unsupported' });
    expect(!reply.ok && reply.message).toMatch(/signed PDF/);
  }
  expect(documentStore.getState().file).toBe(signed);
});

it('PDF agent refuses an area outside the visible page', async () => {
  agent = await openAgent(await textPdf());
  const before = documentStore.getState().file!.bytes;
  const [reply] = await send(agent, 'off-page', [
    call('pdf_redact_area', {
      areas: [{ page: 1, rect: { left: 5000, bottom: 5000, right: 5100, top: 5100 } }],
    }),
  ]);
  expect(reply).toMatchObject({ ok: false, code: 'invalid' });
  expect(!reply!.ok && reply!.message).toMatch(/outside the visible page/);
  expect(documentStore.getState().file!.bytes).toBe(before);
});

it('PDF agent is told what else went and where the redacted text still stands', async () => {
  agent = await openAgent(await textPdf());
  await runDocumentOp('metadata', (doc) => {
    writeMetadata(doc, { title: 'Page one' });
    const place = { left: 20, bottom: 20, right: 90, top: 40 };
    createField(doc, 1, { type: FIELD.TEXTFIELD, rect: place, name: 'Total', value: 'Page one' });
  });
  const rect = around(0, 'Page one');
  for (const [name, input] of [
    ['pdf_redact_area', { areas: [{ page: 1, rect }] }],
    ['pdf_redact_text', { page: 1, find: 'Page one' }],
    ['pdf_redactions_apply', {}],
  ] as const) {
    if (name === 'pdf_redactions_apply') await protectActions.markArea(0, rect);
    const [result] = await send(agent, name, [call(name, input)]);
    expect(JSON.stringify(result)).toContain('still in: properties (');
    expect(JSON.stringify(result)).toMatch(/also removed, [^;]*the form field \\\\*"Total/);
    await agent.undoRun({ runId: name });
  }
});
