// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { documentStore } from '@/app/stores/documentStore';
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
  documentStore.getState().close();
});
it('PDF presets and selection capture make no provider or host request until an explicit action', async () => {
  await documentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await makeFixture('text') });
  surface = createPdfAgentSurface();
  const requestAgent = vi.fn();
  const host = { requestAgent } as unknown as AgentHostPort;
  expect(PDF_AGENT_PRESETS).toHaveLength(9);
  expect(resolvePdfAgentPreset('pdf.redact')?.requiresSelection).toBe(true);
  const capture = capturePdfTextSelection(surface, documentStore.getState().doc!, {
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
  expect(documentStore.getState().dirty).toBe(false);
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
  await documentStore
    .getState()
    .openBytes({ name: 'first.pdf', bytes: await makeFixture('text') });
  surface = createPdfAgentSurface();
  const displayed = documentStore.getState().doc!;
  await documentStore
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

// docs/spec/pdf-agent.md, Presets: the context holds only the first pages of a long PDF
it('the PDF Summarize preset reads every page of a long PDF without asking', () => {
  const prompt = PDF_AGENT_PRESETS.find((preset) => preset.id === 'pdf.summarize')!.prompt;
  expect(prompt).toMatch(/^Summarize the captured selection, or the PDF/);
  expect(prompt).toContain('pdf_read_pages');
  expect(prompt).toContain('without asking');
});
