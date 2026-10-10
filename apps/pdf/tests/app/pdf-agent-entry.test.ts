// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { makeFixture } from '../engine/helpers/fixtures';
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
  await useDocumentStore
    .getState()
    .openBytes({ name: 'entry.pdf', bytes: await makeFixture('text') });
  surface = createPdfAgentSurface({ sessionId: 'entry' });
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
  useDocumentStore.getState().close();
  useAnnotationStore.getState().setTextSelection(null);
  vi.restoreAllMocks();
});
const select = () => {
  const selection = { pageIndex: 0, start: 6, count: 8 };
  useAnnotationStore.getState().setTextSelection(selection);
  return capturePdfAgentSelection(useDocumentStore.getState().doc!, selection);
};
it('PDF entry gates visibility through accepted surface access and preserves methods', async () => {
  expect(getPdfAgentEntry().available).toBe(false);
  await entry.surface.setAccess({ generation: 1, available: true });
  expect(getPdfAgentEntry().available).toBe(true);
  expect(entry.surface.reconcileUndo).toBeTypeOf('function');
  const context = await entry.surface.inspect({ sessionId: 'entry', requestId: 'inspect' });
  expect(context.ok).toBe(true);
  const revoke = entry.surface.setAccess({ generation: 2, available: false });
  expect(getPdfAgentEntry().available).toBe(false);
  await revoke;
  expect((await entry.surface.setAccess({ generation: 1, available: true })).ok).toBe(false);
  expect(getPdfAgentEntry().available).toBe(false);
});
it('PDF native selection Ask AI preserves captured text after focus without sending', async () => {
  await entry.surface.setAccess({ generation: 1, available: true });
  expect(select().ok).toBe(true);
  const prepared = getPdfAgentEntry().prepare();
  expect(prepared.ok).toBe(true);
  if (!prepared.ok) return;
  useAnnotationStore.getState().setTextSelection(null);
  expect(requestAgent).not.toHaveBeenCalled();
  expect(getPdfAgentEntry().request(prepared.value, { intent: 'compose' }).ok).toBe(true);
  expect(requestAgent).toHaveBeenCalledTimes(1);
  expect(requestAgent.mock.calls[0]![0]).toMatchObject({
    sessionId: 'entry',
    intent: 'compose',
    selectionId: expect.any(String),
  });
  const context = await entry.surface.inspect({
    requestId: 'captured',
    sessionId: 'entry',
    selectionId: requestAgent.mock.calls[0]![0].selectionId,
  });
  expect(context.ok && context.value.document).toBe('One True');
});
it('PDF entry rejects source, revision, permission and provider changes after capture', async () => {
  await entry.surface.setAccess({ generation: 1, available: true });
  select();
  const prepared = getPdfAgentEntry().prepare();
  if (!prepared.ok) throw new Error('Missing captured action');
  await entry.surface.setAccess({ generation: 2, available: true });
  expect(getPdfAgentEntry().request(prepared.value, { intent: 'compose' }).ok).toBe(false);
  select();
  const revised = getPdfAgentEntry().prepare();
  if (!revised.ok) throw new Error('Missing captured action');
  useDocumentStore.setState({ revision: useDocumentStore.getState().revision + 1 });
  expect(getPdfAgentEntry().request(revised.value, { intent: 'compose' }).ok).toBe(false);
  select();
  const swapped = getPdfAgentEntry().prepare();
  if (!swapped.ok) throw new Error('Missing captured action');
  await useDocumentStore
    .getState()
    .openBytes({ name: 'other.pdf', bytes: await makeFixture('text') });
  expect(
    getPdfAgentEntry().request(swapped.value, { intent: 'send-preset', presetId: 'pdf.summarize' })
      .ok,
  ).toBe(false);
  expect(requestAgent).not.toHaveBeenCalled();
});
it('PDF selection controls hide on clear, source replacement, revoke and disposal', async () => {
  await entry.surface.setAccess({ generation: 1, available: true });
  select();
  expect(getPdfAgentEntry().selection).not.toBeNull();
  useAnnotationStore.getState().setTextSelection(null);
  expect(getPdfAgentEntry().selection).toBeNull();
  select();
  useDocumentStore.getState().close();
  expect(getPdfAgentEntry().selection).toBeNull();
  expect(getPdfAgentEntry().available).toBe(false);
  entry.dispose();
  expect(getPdfAgentEntry().available).toBe(false);
  expect(requestAgent).not.toHaveBeenCalled();
});

it('PDF entry blocks permission drift and does not widen an uncaptured native selection', async () => {
  await entry.surface.setAccess({ generation: 1, available: true });
  const native = { pageIndex: 0, start: 6, count: 8 };
  useAnnotationStore.getState().setTextSelection(native);
  expect(getPdfAgentEntry().prepare()).toMatchObject({ ok: false, code: 'stale' });
  expect(select().ok).toBe(true);
  const prepared = getPdfAgentEntry().prepare();
  if (!prepared.ok) throw new Error('Missing action');
  const doc = useDocumentStore.getState().doc!;
  vi.spyOn(doc.m, 'EPDF_IsOwnerUnlocked').mockReturnValue(false);
  vi.spyOn(doc.m, 'FPDF_GetDocPermissions').mockReturnValue(0);
  expect(getPdfAgentEntry().request(prepared.value, { intent: 'compose' }).ok).toBe(false);
  useDocumentStore.setState({});
  expect(getPdfAgentEntry().available).toBe(false);
  expect(getPdfAgentEntry().selection).toBeNull();
  expect(requestAgent).not.toHaveBeenCalled();
});
it('PDF entry prevents duplicate and foreign prepared actions', async () => {
  await entry.surface.setAccess({ generation: 1, available: true });
  select();
  const prepared = getPdfAgentEntry().prepare();
  if (!prepared.ok) throw new Error('Missing action');
  expect(getPdfAgentEntry().request({ ...prepared.value }, { intent: 'compose' }).ok).toBe(false);
  expect(getPdfAgentEntry().request(prepared.value, { intent: 'compose' }).ok).toBe(true);
  expect(getPdfAgentEntry().request(prepared.value, { intent: 'compose' }).ok).toBe(false);
  expect(requestAgent).toHaveBeenCalledTimes(1);
});
it('PDF entry keeps late activation hidden after revocation and disposal', async () => {
  const settles = new Map<number, () => void>();
  const original = surface.setAccess.bind(surface);
  vi.spyOn(surface, 'setAccess').mockImplementation(async (access) => {
    const result = await original(access);
    if (access.available)
      await new Promise<void>((resolve) => {
        settles.set(access.generation, resolve);
      });
    return result;
  });
  const activating = entry.surface.setAccess({ generation: 1, available: true });
  await vi.waitFor(() => expect(settles.has(1)).toBe(true));
  expect(getPdfAgentEntry().available).toBe(false);
  await entry.surface.setAccess({ generation: 2, available: false });
  settles.get(1)!();
  await activating;
  expect(getPdfAgentEntry().available).toBe(false);
  const activatingAgain = entry.surface.setAccess({ generation: 3, available: true });
  await vi.waitFor(() => expect(settles.has(3)).toBe(true));
  entry.dispose();
  settles.get(3)!();
  await activatingAgain;
  expect(getPdfAgentEntry().available).toBe(false);
});
it('PDF entry forwards optional and future methods with their original receiver', async () => {
  const extended = surface as typeof surface & { receiver(): unknown };
  extended.receiver = function () {
    return this;
  };
  const wrapped = entry.surface as typeof extended;
  expect(wrapped.receiver()).toBe(surface);
  expect(wrapped.receiver).toBe(wrapped.receiver);
  const reconcile = vi.spyOn(surface, 'reconcileUndo');
  await wrapped.reconcileUndo({
    requestId: 'unknown',
    sessionId: 'entry',
    target: { runId: 'unknown' },
    expected: {
      sessionId: 'entry',
      sourceGeneration: useDocumentStore.getState().sourceGeneration,
      revision: 'unknown',
    },
  });
  expect(reconcile).toHaveBeenCalledOnce();
});
it('PDF entry old disposal cannot hide a replacement session', async () => {
  const replacement = installPdfAgentEntry({
    surface,
    sessionId: 'entry',
    host: { requestAgent } as unknown as AgentHostPort,
  });
  await replacement.surface.setAccess({ generation: 1, available: true });
  entry.dispose();
  expect(getPdfAgentEntry().available).toBe(true);
  replacement.dispose();
  expect(getPdfAgentEntry().available).toBe(false);
});

it('PDF entry rejects a superseded selection instead of sending an older prepared scope', async () => {
  await entry.surface.setAccess({ generation: 1, available: true });
  select();
  const prepared = getPdfAgentEntry().prepare();
  if (!prepared.ok) throw new Error('Missing original capture');
  const next = { pageIndex: 0, start: 0, count: 5 };
  useAnnotationStore.getState().setTextSelection(next);
  capturePdfAgentSelection(useDocumentStore.getState().doc!, next);
  expect(getPdfAgentEntry().request(prepared.value, { intent: 'compose' })).toMatchObject({
    ok: false,
    code: 'stale',
  });
  expect(requestAgent).not.toHaveBeenCalled();
});
