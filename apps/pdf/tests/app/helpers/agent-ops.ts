// SPDX-License-Identifier: Apache-2.0
/** Drives the PDF agent surface through one Send for the operation tests. */
import { expect } from 'vitest';
import type { AgentHostPort, OfficeFile } from '@gladoffice/platform';
import { makeFixture } from '../../engine/helpers/fixtures';
import { addDisplayedText } from '../../engine/helpers/page-tools';
import { createPdfAgentSurface, type PdfAgentSurface } from '@/app/ai/agent-surface';
import { documentStore } from '@/app/stores/documentStore';
import { PdfDocument } from '@/engine/pdfium/document';

/** A two-page PDF whose pages read "Page one" and "Page two" (plus `extra` lines). */
export async function textPdf(extra: [number, string][] = []): Promise<Uint8Array> {
  const fixture = await PdfDocument.open(await makeFixture('two-pages'));
  addDisplayedText(fixture, 0, 'Page one', 40, 100);
  addDisplayedText(fixture, 1, 'Page two', 40, 100);
  for (const [page, text] of extra) addDisplayedText(fixture, page, text, 40, 200);
  const bytes = fixture.save();
  fixture.dispose();
  return bytes;
}

export async function openAgent(
  bytes: Uint8Array,
  options: {
    openOutput?: (file: OfficeFile) => void;
    readAttachment?: AgentHostPort['readAttachment'];
  } = {},
): Promise<PdfAgentSurface> {
  await documentStore.getState().openBytes({ name: 'source.pdf', bytes });
  return createPdfAgentSurface(options);
}

export const call = (name: string, input: Record<string, unknown> = {}) => ({
  id: name,
  name,
  input,
});

/** One Send: begin, the tool calls in order, end. */
export async function send(
  agent: PdfAgentSurface,
  runId: string,
  calls: ReturnType<typeof call>[],
  options: { selectionId?: string; attachmentIds?: string[] } = {},
) {
  await agent.inspect({});
  expect(
    await agent.beginRun({
      runId,
      attachmentIds: options.attachmentIds ?? [],
      ...(options.selectionId ? { selectionId: options.selectionId } : {}),
    }),
  ).toEqual({ ok: true, value: null });
  const replies = [];
  for (const item of calls) replies.push(await agent.execute({ runId, call: item }));
  await agent.endRun({ runId });
  return replies;
}

/** Reopen the current saved bytes and read them. */
export async function saved<T>(read: (doc: PdfDocument) => T): Promise<T> {
  const doc = await PdfDocument.open(documentStore.getState().file!.bytes);
  try {
    return read(doc);
  } finally {
    doc.dispose();
  }
}

export async function toolNames(agent: PdfAgentSurface, selectionId?: string) {
  const context = await agent.inspect(selectionId ? { selectionId } : {});
  return context.ok ? context.value.manifest.tools.map((tool) => tool.name) : [];
}
