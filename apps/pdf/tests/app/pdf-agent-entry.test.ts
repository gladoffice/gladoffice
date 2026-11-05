// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { documentStore } from '@/app/stores/documentStore';
import { annotationStore } from '@/app/stores/annotationStore';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { makeFixture } from '../engine/helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { createField, FIELD } from '@/engine/pdfium/forms';
import type { AgentHostPort } from '@gladoffice/platform';
import {
  installPdfAgentEntry,
  getPdfAgentEntry,
  capturePdfAgentSelection,
} from '@/app/components/ai/pdf-agent-entry';

let surface: ReturnType<typeof createPdfAgentSurface>;
let entry: ReturnType<typeof installPdfAgentEntry>;
const requestAgent = vi.fn();
beforeEach(async () => {
  await documentStore.getState().openBytes({ name: 'entry.pdf', bytes: await makeFixture('text') });
  surface = createPdfAgentSurface();
  entry = installPdfAgentEntry({
    surface,
    sessionId: 'entry',
    host: { requestAgent } as unknown as AgentHostPort,
  });
  requestAgent.mockReset();
});
afterEach(() => {
  entry.dispose();
  surface.dispose();
  documentStore.getState().close();
  annotationStore.getState().setTextSelection(null);
  vi.restoreAllMocks();
});
const select = () => {
  const selection = { pageIndex: 0, start: 6, count: 8 };
  annotationStore.getState().setTextSelection(selection);
  return capturePdfAgentSelection(documentStore.getState().doc!, selection);
};
it('PDF entry gates visibility through the shell AI availability', async () => {
  expect(getPdfAgentEntry().available).toBe(false);
  entry.setAvailable(true);
  expect(getPdfAgentEntry().available).toBe(true);
  const context = await surface.inspect({});
  expect(context.ok).toBe(true);
  entry.setAvailable(false);
  expect(getPdfAgentEntry().available).toBe(false);
});
it('PDF native selection Ask AI preserves captured text after focus without sending', async () => {
  entry.setAvailable(true);
  expect(select().ok).toBe(true);
  const prepared = getPdfAgentEntry().prepare();
  expect(prepared.ok).toBe(true);
  if (!prepared.ok) return;
  annotationStore.getState().setTextSelection(null);
  expect(requestAgent).not.toHaveBeenCalled();
  expect(getPdfAgentEntry().request(prepared.value, { intent: 'compose' }).ok).toBe(true);
  expect(requestAgent).toHaveBeenCalledTimes(1);
  expect(requestAgent.mock.calls[0]![0]).toMatchObject({
    sessionId: 'entry',
    intent: 'compose',
    selectionId: expect.any(String),
  });
  const context = await surface.inspect({
    selectionId: requestAgent.mock.calls[0]![0].selectionId,
  });
  expect(context.ok && context.value.document).toBe('One True');
});
it('PDF entry rejects source, revision, permission and provider changes after capture', async () => {
  entry.setAvailable(true);
  select();
  const prepared = getPdfAgentEntry().prepare();
  if (!prepared.ok) throw new Error('Missing captured action');
  entry.setAvailable(false);
  entry.setAvailable(true);
  expect(getPdfAgentEntry().request(prepared.value, { intent: 'compose' }).ok).toBe(false);
  select();
  const revised = getPdfAgentEntry().prepare();
  if (!revised.ok) throw new Error('Missing captured action');
  documentStore.setState({ revision: documentStore.getState().revision + 1 });
  expect(getPdfAgentEntry().request(revised.value, { intent: 'compose' }).ok).toBe(false);
  select();
  const swapped = getPdfAgentEntry().prepare();
  if (!swapped.ok) throw new Error('Missing captured action');
  await documentStore.getState().openBytes({ name: 'other.pdf', bytes: await makeFixture('text') });
  expect(
    getPdfAgentEntry().request(swapped.value, { intent: 'send-preset', presetId: 'pdf.summarize' })
      .ok,
  ).toBe(false);
  expect(requestAgent).not.toHaveBeenCalled();
});
it('PDF selection controls hide on clear, source replacement, revoke and disposal', async () => {
  entry.setAvailable(true);
  select();
  expect(getPdfAgentEntry().selection).not.toBeNull();
  annotationStore.getState().setTextSelection(null);
  expect(getPdfAgentEntry().selection).toBeNull();
  select();
  documentStore.getState().close();
  expect(getPdfAgentEntry().selection).toBeNull();
  expect(getPdfAgentEntry().available).toBe(false);
  entry.dispose();
  expect(getPdfAgentEntry().available).toBe(false);
  expect(requestAgent).not.toHaveBeenCalled();
});

it('PDF entry blocks permission drift and does not widen an uncaptured native selection', async () => {
  entry.setAvailable(true);
  const native = { pageIndex: 0, start: 6, count: 8 };
  annotationStore.getState().setTextSelection(native);
  expect(getPdfAgentEntry().prepare()).toMatchObject({ ok: false, code: 'stale' });
  expect(select().ok).toBe(true);
  const prepared = getPdfAgentEntry().prepare();
  if (!prepared.ok) throw new Error('Missing action');
  const doc = documentStore.getState().doc!;
  vi.spyOn(doc.m, 'EPDF_IsOwnerUnlocked').mockReturnValue(false);
  vi.spyOn(doc.m, 'FPDF_GetDocPermissions').mockReturnValue(0);
  expect(getPdfAgentEntry().request(prepared.value, { intent: 'compose' }).ok).toBe(false);
  documentStore.setState({});
  expect(getPdfAgentEntry().available).toBe(false);
  expect(getPdfAgentEntry().selection).toBeNull();
  expect(requestAgent).not.toHaveBeenCalled();
});
it('PDF entry prevents duplicate and foreign prepared actions', async () => {
  entry.setAvailable(true);
  select();
  const prepared = getPdfAgentEntry().prepare();
  if (!prepared.ok) throw new Error('Missing action');
  expect(getPdfAgentEntry().request({ ...prepared.value }, { intent: 'compose' }).ok).toBe(false);
  expect(getPdfAgentEntry().request(prepared.value, { intent: 'compose' }).ok).toBe(true);
  expect(getPdfAgentEntry().request(prepared.value, { intent: 'compose' }).ok).toBe(false);
  expect(requestAgent).toHaveBeenCalledTimes(1);
});
it('PDF entry old disposal cannot hide a replacement session', async () => {
  const replacement = installPdfAgentEntry({
    surface,
    sessionId: 'entry',
    host: { requestAgent } as unknown as AgentHostPort,
  });
  replacement.setAvailable(true);
  entry.dispose();
  expect(getPdfAgentEntry().available).toBe(true);
  replacement.dispose();
  expect(getPdfAgentEntry().available).toBe(false);
});

it('PDF entry rejects a superseded selection instead of sending an older prepared scope', async () => {
  entry.setAvailable(true);
  select();
  const prepared = getPdfAgentEntry().prepare();
  if (!prepared.ok) throw new Error('Missing original capture');
  const next = { pageIndex: 0, start: 0, count: 5 };
  annotationStore.getState().setTextSelection(next);
  capturePdfAgentSelection(documentStore.getState().doc!, next);
  expect(getPdfAgentEntry().request(prepared.value, { intent: 'compose' })).toMatchObject({
    ok: false,
    code: 'stale',
  });
  expect(requestAgent).not.toHaveBeenCalled();
});

it('PDF Fill form is offered only when the PDF has a form', async () => {
  entry.setAvailable(true);
  expect(getPdfAgentEntry().canFillForms).toBe(false);
  const prepared = getPdfAgentEntry().prepare();
  if (!prepared.ok) throw new Error(prepared.message);
  expect(
    getPdfAgentEntry().request(prepared.value, {
      intent: 'send-preset',
      presetId: 'pdf.fill-form',
    }),
  ).toMatchObject({ ok: false, code: 'forbidden' });
  const doc = await PdfDocument.open(await makeFixture('text'));
  createField(doc, 0, {
    type: FIELD.TEXTFIELD,
    name: 'Email',
    value: '',
    rect: { left: 300, bottom: 500, right: 450, top: 524 },
  });
  const bytes = doc.save();
  doc.dispose();
  await documentStore.getState().openBytes({ name: 'form.pdf', bytes });
  expect(getPdfAgentEntry().canFillForms).toBe(true);
});
