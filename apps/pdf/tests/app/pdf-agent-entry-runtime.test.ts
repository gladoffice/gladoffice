// SPDX-License-Identifier: Apache-2.0
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { flushSync } from 'svelte';
import '../engine/helpers/pdfium';
import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import type { AgentHostPort, AgentLaunchRequest } from '@gladoffice/platform';
import TextLayer from '@/app/components/stage/TextLayer.svelte';
import { installPdfAgentEntry, getPdfAgentEntry } from '@/app/components/ai/pdf-agent-entry';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { documentStore } from '@/app/stores/documentStore';
import { annotationStore } from '@/app/stores/annotationStore';
import { viewStore } from '@/app/stores/viewStore';
import { initI18n, changeLanguage } from '@/app/i18n.svelte';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { selectionRects } from '@/engine/pdfium/textsel';
import { rectToDevice } from '@/engine/pdfium/coords';
import { makeFixture } from '../engine/helpers/fixtures';
import {
  createAgentSession,
  type AgentSession,
} from '../../../../packages/ai-web/src/agent-session';
import {
  createAgentPanelModel,
  type AgentPanelModel,
} from '../../../../packages/ai-web/src/agent-panel';
import {
  createAgentPanelLauncher,
  type AgentPanelLauncher,
} from '../../../../packages/ai-web/src/agent-panel-launch';
import { loadPdfAgentPresets } from '../../../../packages/ai-web/src/agent-panel-pdf-presets';
import { forgetConfiguration, setConfiguration } from '../../../../packages/ai-web/src/settings';
import { getPlatform } from '@/platform';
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
let entry: ReturnType<typeof installPdfAgentEntry> | undefined;
let surface: ReturnType<typeof createPdfAgentSurface> | undefined;
let session: AgentSession | undefined;
let model: AgentPanelModel | undefined;
let launcher: AgentPanelLauncher | undefined;
afterEach(async () => {
  await cleanupSvelte();
  await launcher?.dispose();
  model?.dispose();
  await session?.dispose();
  entry?.dispose();
  surface?.dispose();
  documentStore.getState().close();
  annotationStore.getState().setTextSelection(null);
  await forgetConfiguration();
  vi.clearAllMocks();
});
async function setup(tool: string, input: Record<string, unknown>) {
  await initI18n();
  await changeLanguage('en');
  await documentStore.getState().openBytes({ name: 'scope.pdf', bytes: await makeFixture('text') });
  viewStore.getState().setTool('select');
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
                    { id: 'selected', function: { name: tool, arguments: JSON.stringify(input) } },
                  ],
                }
              : { content: 'Finished selected action.' },
            finish_reason: first ? 'tool_calls' : 'stop',
          },
        ],
      }),
    );
  });
  const launches: ReturnType<AgentPanelLauncher['launch']>[] = [];
  const requestAgent = vi.fn((request: AgentLaunchRequest) => {
    launches.push(launcher!.launch(request));
  });
  surface = createPdfAgentSurface();
  entry = installPdfAgentEntry({
    surface,
    sessionId: 'mounted-entry',
    host: { requestAgent } as unknown as AgentHostPort,
  });
  session = createAgentSession({
    sessionId: 'mounted-entry',
    surface: surface,
    fetch,
  });
  model = createAgentPanelModel(session);
  const presets = await loadPdfAgentPresets('en');
  const onOpen = vi.fn(() => {
    screen.getByRole('textbox').focus();
    annotationStore.getState().setTextSelection(null);
  });
  launcher = createAgentPanelLauncher({
    sessionId: 'mounted-entry',
    session,
    model,
    resolvePreset: (id) => presets.find((preset) => preset.id === id),
    onOpen,
  });
  await setConfiguration({
    provider: 'openai',
    model: 'mock',
    apiKey: 'ENTRY_KEY_SENTINEL',
    remember: false,
    verified: true,
  });
  entry!.setAvailable(true);
  await waitFor(() => expect(getPdfAgentEntry().available).toBe(true));
  renderSvelte(TextLayer, { pageIndex: 0, zoom: 1 });
  const composer = document.body.appendChild(document.createElement('input'));
  composer.setAttribute('aria-label', 'Shared composer fixture');
  const layer = screen.getByTestId('text-layer-0');
  Object.defineProperty(layer, 'setPointerCapture', { configurable: true, value: vi.fn() });
  const doc = documentStore.getState().doc!;
  const point = (index: number) => {
    const r = rectToDevice(doc, 0, selectionRects(doc, 0, index, 1)[0]!, 1);
    return { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
  };
  fireEvent(layer, new MouseEvent('pointerdown', { bubbles: true, button: 0, ...point(6) }));
  fireEvent(layer, new MouseEvent('pointermove', { bubbles: true, button: 0, ...point(13) }));
  fireEvent(layer, new MouseEvent('pointerup', { bubbles: true, button: 0, ...point(13) }));
  await vi.dynamicImportSettled();
  await screen.findByRole('button', { name: 'Ask AI' });
  return { fetch, requests, requestAgent, launches, onOpen };
}
it('mounted PDF Ask AI composes its captured native scope in the real shared model without a provider request', async () => {
  const { fetch, launches, onOpen } = await setup('pdf_read_selection', {});
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Ask AI' }));
  const results = await Promise.all(launches);
  flushSync();
  expect(results).toMatchObject([{ ok: true, value: { kind: 'composed' } }]);
  expect(onOpen).toHaveBeenCalledOnce();
  expect(screen.getByRole('textbox')).toHaveFocus();
  expect(model!.snapshot.queue).toEqual([
    expect.objectContaining({ summary: 'Page 1, 8 characters: “One True”' }),
  ]);
  expect(fetch).not.toHaveBeenCalled();
  expect(getPlatform).not.toHaveBeenCalled();
});
it.each([
  ['pdf.summarize', 'pdf_read_selection', {}, false],
  ['pdf.rewrite', 'pdf_replace_selection', { replacement: 'Better' }, true],
  ['pdf.redact', 'pdf_redact_selection', {}, true],
] as const)(
  'mounted PDF %s preset sends through the real shared launcher and preserves saved surrounding content',
  async (presetId, tool, input, mutated) => {
    const { fetch, requests, launches } = await setup(tool, input);
    // the user allows the redaction once in the dock (docs/spec/ai.md)
    const asked: unknown[] = [];
    const stopAsking = session!.subscribe((snapshot) => {
      if (!snapshot.confirm || asked.includes(snapshot.confirm.id)) return;
      asked.push(snapshot.confirm.id);
      queueMicrotask(() => model!.answerConfirm(true));
    });
    const before = documentStore.getState().file!.bytes.slice();
    fireEvent.click(screen.getByText('Suggested prompts'));
    flushSync();
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId(`pdf-ai-preset-${presetId}`));
    const results = await Promise.all(launches);
    flushSync();
    expect(results).toMatchObject([
      { ok: true, value: { kind: 'sent', run: { accepted: true, outcome: 'finished' } } },
    ]);
    stopAsking();
    expect(asked).toHaveLength(presetId === 'pdf.redact' ? 1 : 0);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(requests)).toContain('One True');
    expect(JSON.stringify(requests)).not.toContain('Hello One True Doc');
    expect(JSON.stringify(requests)).not.toContain('pdf_pages_delete');
    const saved = await PdfDocument.open(documentStore.getState().file!.bytes);
    try {
      const text = extractPageText(saved, 0);
      expect(text).toContain('Hello');
      expect(text).toContain('Doc');
      if (mutated) expect(text).not.toContain('One True');
      else expect(documentStore.getState().file!.bytes).toEqual(before);
      if (presetId === 'pdf.rewrite') expect(text).toContain('Better');
    } finally {
      saved.dispose();
    }
    if (mutated) {
      const sent = results[0]!;
      if (!sent.ok || sent.value.kind !== 'sent') throw new Error('Missing completed preset run');
      await forgetConfiguration();
      flushSync();
      flushSync(() => entry!.setAvailable(false));
      expect(getPdfAgentEntry().available).toBe(false);
      await model!.undo(sent.value.kind === 'sent' ? sent.value.run.runId : '');
      flushSync();
      expect(model!.snapshot.notice).toBe('undone');
      const restored = await PdfDocument.open(documentStore.getState().file!.bytes);
      try {
        expect(extractPageText(restored, 0)).toContain('Hello One True Doc');
      } finally {
        restored.dispose();
      }
      expect(fetch).toHaveBeenCalledTimes(2);
    }
    expect(getPlatform).not.toHaveBeenCalled();
    expect(JSON.stringify(session!.snapshot)).not.toContain('ENTRY_KEY_SENTINEL');
  },
);
