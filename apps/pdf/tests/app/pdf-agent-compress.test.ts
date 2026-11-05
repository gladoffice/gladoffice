// SPDX-License-Identifier: Apache-2.0
// pdf_compress never reports growth as success (docs/spec/pdf-agent.md, Compress).
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import type { PdfAgentSurface } from '@/app/ai/agent-surface';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { addDisplayedText } from '../engine/helpers/page-tools';
import { call, openAgent, send, textPdf } from './helpers/agent-ops';

// a compression that makes the file bigger, as re-encoding a small file can
vi.mock('@/engine/pdfium/compress', () => ({
  compressDocument: (doc: Parameters<typeof addDisplayedText>[0]) => {
    for (let line = 0; line < 40; line++) addDisplayedText(doc, 0, `Padding ${line}`, 40, 300);
  },
}));

let agent: PdfAgentSurface | undefined;
afterEach(() => {
  agent?.dispose();
  agent = undefined;
  documentStore.getState().close();
});

it('PDF compress keeps the original when the result is not smaller', async () => {
  agent = await openAgent(await textPdf());
  const before = documentStore.getState().file!.bytes;
  const entries = historyStore.getState().past.length;
  const [reply] = await send(agent, 'grow', [call('pdf_compress', { quality: 'high' })]);
  expect(documentStore.getState().file!.bytes).toBe(before);
  expect(historyStore.getState().past.length).toBe(entries);
  expect(reply!.ok && reply!.value.mutated).toBeFalsy();
  const output = reply!.ok ? reply!.value.output : '';
  expect(output).toContain('not smaller');
  expect(output).toContain('kept the original');
});

it('PDF compress with removeMetadata keeps the result and says the file did not get smaller', async () => {
  agent = await openAgent(await textPdf());
  const before = documentStore.getState().file!.bytes.length;
  const [reply] = await send(agent, 'grow', [
    call('pdf_compress', { quality: 'high', removeMetadata: true }),
  ]);
  expect(documentStore.getState().file!.bytes.length).toBeGreaterThan(before);
  expect(reply).toMatchObject({ ok: true, value: { mutated: true } });
  expect(reply!.ok && reply!.value.output).toContain('not smaller');
});
