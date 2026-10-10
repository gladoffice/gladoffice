// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { useDocumentStore } from '@/app/stores/documentStore';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import {
  capturePdfTextSelection,
  PDF_AGENT_PRESETS,
  requestPdfAgentAction,
  resolvePdfAgentPreset,
} from '@/app/ai/presets';
import type { AgentHostPort } from '@gladoffice/platform';
let surface: ReturnType<typeof createPdfAgentSurface> | undefined;
afterEach(() => {
  surface?.dispose();
  useDocumentStore.getState().close();
});
it('PDF presets and selection capture make no provider or host request until an explicit action', async () => {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await makeFixture('text') });
  surface = createPdfAgentSurface({ sessionId: 'presets' });
  const requestAgent = vi.fn();
  const host = { requestAgent } as unknown as AgentHostPort;
  expect(PDF_AGENT_PRESETS).toHaveLength(9);
  expect(resolvePdfAgentPreset('pdf.redact')?.requiresSelection).toBe(true);
  const capture = capturePdfTextSelection(surface, useDocumentStore.getState().doc!, {
    pageIndex: 0,
    start: 6,
    count: 8,
  });
  expect(capture.ok).toBe(true);
  expect(requestAgent).not.toHaveBeenCalled();
  if (!capture.ok) return;
  expect(
    requestPdfAgentAction({
      host,
      sessionId: 'presets',
      available: true,
      selectionId: capture.value.selectionId,
      presetId: 'pdf.redact',
      intent: 'compose',
    }).ok,
  ).toBe(true);
  expect(requestAgent).toHaveBeenCalledWith({
    requestId: expect.any(String),
    sessionId: 'presets',
    selectionId: capture.value.selectionId,
    presetId: 'pdf.redact',
    intent: 'compose',
  });
  expect(useDocumentStore.getState().dirty).toBe(false);
  expect(
    requestPdfAgentAction({
      host,
      sessionId: 'presets',
      available: false,
      presetId: 'pdf.redact',
      intent: 'send-preset',
    }).ok,
  ).toBe(false);
  expect(requestAgent).toHaveBeenCalledTimes(1);
});
it('PDF selection capture rejects the old displayed document after a source swap', async () => {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'first.pdf', bytes: await makeFixture('text') });
  surface = createPdfAgentSurface({ sessionId: 'presets' });
  const displayed = useDocumentStore.getState().doc!;
  await useDocumentStore
    .getState()
    .openBytes({ name: 'second.pdf', bytes: await makeFixture('text') });
  expect(
    capturePdfTextSelection(surface, displayed, { pageIndex: 0, start: 6, count: 8 }),
  ).toMatchObject({ ok: false, code: 'stale' });
});

it('PDF explicit launches mint independent action identities', () => {
  const requestAgent = vi.fn();
  const options = {
    host: { requestAgent } as unknown as AgentHostPort,
    sessionId: 'presets',
    available: true,
    intent: 'compose' as const,
  };
  requestPdfAgentAction(options);
  requestPdfAgentAction(options);
  expect(requestAgent.mock.calls[0]![0].requestId).toEqual(expect.any(String));
  expect(requestAgent.mock.calls[0]![0].requestId).not.toBe(
    requestAgent.mock.calls[1]![0].requestId,
  );
});
