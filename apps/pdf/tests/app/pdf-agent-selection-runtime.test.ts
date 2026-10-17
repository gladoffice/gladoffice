// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { runDocumentOp, undoDocumentOp } from '@/app/document/runDocumentOp';
import { ANNOT, createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import { extractPageText } from '@/engine/pdfium/text';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { capturePdfTextSelection, resolvePdfAgentPreset } from '@/app/ai/presets';
import { useDocumentStore } from '@/app/stores/documentStore';
import {
  createAgentSession,
  type AgentSession,
} from '../../../../packages/ai-web/src/agent-session';
import { forgetConfiguration, setConfiguration } from '../../../../packages/ai-web/src/settings';
vi.mock('@gladoffice/agent-core', () => import('../../../../packages/agent-core/src/index'));
const store = vi.hoisted(() => ({
  get: vi.fn(async () => null),
  set: vi.fn(async () => undefined),
}));
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }));
vi.mock('@/platform', () => ({
  PDF_FILTER: { name: 'PDF', extensions: ['pdf'] },
  getPlatform: vi.fn(() => {
    throw new Error('Unexpected file lifecycle');
  }),
}));
let agent: AgentSession | undefined;
let surface: ReturnType<typeof createPdfAgentSurface> | undefined;
afterEach(async () => {
  await agent?.dispose();
  surface?.dispose();
  agent = undefined;
  surface = undefined;
  useDocumentStore.getState().close();
  await forgetConfiguration();
  vi.clearAllMocks();
});
it.each([
  ['pdf.summarize', 'pdf_read_selection', {}, 'A short summary.'],
  ['pdf.review-summary', 'pdf_read_selection', {}, 'A review of the selected phrase.'],
  ['pdf.translate', 'pdf_read_selection', {}, 'A translation of the selected phrase.'],
  ['pdf.rewrite', 'pdf_replace_selection', { replacement: 'Better' }, 'Rewrote the selection.'],
  ['pdf.redact', 'pdf_redact_selection', {}, 'Redacted the selection.'],
] as const)(
  'PDF shared runtime keeps %s in the captured native text scope',
  async (presetId, tool, input, answer) => {
    await useDocumentStore
      .getState()
      .openBytes({ name: 'scope.pdf', bytes: await makeFixture('text') });
    surface = createPdfAgentSurface();
    const selected = capturePdfTextSelection(surface, useDocumentStore.getState().doc!, {
      pageIndex: 0,
      start: 6,
      count: 8,
    });
    if (!selected.ok) throw new Error(selected.message);
    const requests: Record<string, unknown>[] = [];
    const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) => {
      requests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      const first = requests.length === 1;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: first
                ? {
                    content: '',
                    tool_calls: [
                      {
                        id: 'selected',
                        function: { name: tool, arguments: JSON.stringify(input) },
                      },
                    ],
                  }
                : { content: answer },
              finish_reason: first ? 'tool_calls' : 'stop',
            },
          ],
        }),
      );
    });
    agent = createAgentSession({
      sessionId: 'selection-runtime',
      surface: surface,
      fetch,
    });
    // redaction asks the user first, who allows it once (docs/spec/ai.md)
    const asked = new Map<string, unknown>();
    const session = agent;
    session.subscribe((snapshot) => {
      const request = snapshot.confirm;
      if (!request || asked.has(request.id)) return;
      asked.set(request.id, request.notice);
      queueMicrotask(() => session.confirm(request.id, true));
    });
    await setConfiguration({
      provider: 'openai',
      model: 'mock',
      apiKey: 'SCOPE_KEY_SENTINEL',
      remember: false,
    });
    expect(fetch).not.toHaveBeenCalled();
    const before = useDocumentStore.getState().file!.bytes.slice();
    const result = await agent.send({
      selectionId: selected.value.selectionId,
      text: resolvePdfAgentPreset(presetId)!.prompt,
    });
    expect(result.outcome, JSON.stringify(result)).toBe('finished');
    expect([...asked.values()]).toEqual(presetId === 'pdf.redact' ? [{ kind: 'redact' }] : []);
    expect(fetch).toHaveBeenCalledTimes(2);
    const sent = JSON.stringify(requests);
    expect(sent).toContain('One True');
    expect(sent).not.toContain('Hello GladOffice PDF');
    expect(sent).not.toContain('pdf_pages_delete');
    const saved = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
    try {
      const text = extractPageText(saved, 0);
      expect(text).toContain('Hello');
      expect(text).toContain('PDF');
      if (presetId === 'pdf.rewrite') {
        expect(text).toContain('Better');
        expect(text).not.toContain('One True');
        expect(result.changes).toHaveLength(1);
      } else if (presetId === 'pdf.redact') {
        expect(text).not.toContain('One True');
        expect(result.changes).toHaveLength(1);
      } else {
        expect(useDocumentStore.getState().file!.bytes).toEqual(before);
        expect(result.changes).toHaveLength(0);
      }
    } finally {
      saved.dispose();
    }
    if (presetId === 'pdf.redact') {
      await runDocumentOp('later manual note', (doc) => {
        createAnnotation(doc, 0, {
          subtype: ANNOT.TEXT,
          rect: { left: 300, bottom: 30, right: 320, top: 50 },
          contents: 'Preserve later manual review',
          name: 'later-note',
        });
      });
      // Undo run waits until the later manual note is undone first.
      expect(await agent.undo(result.runId)).toEqual({ ok: true, value: 'not-latest' });
      expect(await undoDocumentOp()).toBe(true);
      expect(await agent.undo(result.runId)).toEqual({ ok: true, value: 'undone' });
      const restored = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
      expect(extractPageText(restored, 0)).toBe('Hello GladOffice PDF');
      expect(readAnnotations(restored, 0)).toEqual([]);
      restored.dispose();
      expect(fetch).toHaveBeenCalledTimes(2);
    }
    expect(JSON.stringify(agent.snapshot)).not.toContain('SCOPE_KEY_SENTINEL');
  },
);
