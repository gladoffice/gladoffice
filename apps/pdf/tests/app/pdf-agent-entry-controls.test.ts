// SPDX-License-Identifier: Apache-2.0
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { flushSync } from 'svelte';
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import TextLayer from '@/app/components/stage/TextLayer.svelte';
import Ribbon from '@/app/components/ribbon/Ribbon.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { annotationStore } from '@/app/stores/annotationStore';
import { viewStore } from '@/app/stores/viewStore';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { makeFixture } from '../engine/helpers/fixtures';
import { selectionRects } from '@/engine/pdfium/textsel';
import { rectToDevice } from '@/engine/pdfium/coords';
import { initI18n, changeLanguage } from '@/app/i18n.svelte';
import type { AgentHostPort } from '@gladoffice/platform';
import { installPdfAgentEntry } from '@/app/components/ai/pdf-agent-entry';

let surface: ReturnType<typeof createPdfAgentSurface>;
let entry: ReturnType<typeof installPdfAgentEntry>;
const requestAgent = vi.fn();
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  await documentStore.getState().openBytes({ name: 'entry.pdf', bytes: await makeFixture('text') });
  viewStore.setState({ tool: 'select', tab: 'home', ribbonCollapsed: false });
  surface = createPdfAgentSurface();
  entry = installPdfAgentEntry({
    surface,
    sessionId: 'entry',
    host: { requestAgent } as unknown as AgentHostPort,
  });
  requestAgent.mockReset();
});
afterEach(async () => {
  await cleanupSvelte();
  entry.dispose();
  surface.dispose();
  documentStore.getState().close();
  annotationStore.getState().setTextSelection(null);
  vi.restoreAllMocks();
});
function dragSelection() {
  const layer = screen.getByTestId('text-layer-0');
  Object.defineProperty(layer, 'setPointerCapture', { configurable: true, value: vi.fn() });
  const doc = documentStore.getState().doc!;
  const point = (index: number) => {
    const r = rectToDevice(doc, 0, selectionRects(doc, 0, index, 1)[0]!, 1);
    return { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
  };
  fireEvent(layer, new MouseEvent('pointerdown', { bubbles: true, button: 0, ...point(6) }));
  flushSync();
  fireEvent(layer, new MouseEvent('pointermove', { bubbles: true, button: 0, ...point(13) }));
  flushSync();
  fireEvent(layer, new MouseEvent('pointerup', { bubbles: true, button: 0, ...point(13) }));
  flushSync();
}
it('PDF native selection Ask AI preserves captured text after focus without sending', async () => {
  entry.setAvailable(true);
  renderSvelte(TextLayer, { pageIndex: 0, zoom: 1 });
  const composer = document.body.appendChild(document.createElement('input'));
  composer.setAttribute('aria-label', 'Composer fixture');
  dragSelection();
  const ask = await screen.findByRole('button', { name: 'Ask AI' });
  expect(requestAgent).not.toHaveBeenCalled();
  fireEvent.pointerDown(ask, { button: 0 });
  flushSync();
  screen.getByRole('textbox').focus();
  fireEvent.click(ask);
  flushSync();
  expect(requestAgent).toHaveBeenCalledTimes(1);
  const request = requestAgent.mock.calls[0]![0];
  expect(request).toMatchObject({
    intent: 'compose',
    sessionId: 'entry',
    selectionId: expect.any(String),
  });
  const context = await surface.inspect({
    selectionId: request.selectionId,
  });
  expect(context.ok && context.value.document).toBe('One True');
  expect(documentStore.getState().dirty).toBe(false);
});
it('PDF preset opening prepares nothing remotely and an explicit preset sends once', async () => {
  entry.setAvailable(true);
  renderSvelte(TextLayer, { pageIndex: 0, zoom: 1 });
  dragSelection();
  const presets = await screen.findByText('Suggested prompts');
  fireEvent.click(presets);
  flushSync();
  expect(requestAgent).not.toHaveBeenCalled();
  const rewrite = screen.getByRole('button', { name: 'Rewrite selection' });
  fireEvent.pointerDown(rewrite, { button: 0 });
  flushSync();
  fireEvent.click(rewrite);
  flushSync();
  expect(requestAgent).toHaveBeenCalledTimes(1);
  expect(requestAgent.mock.calls[0]![0]).toMatchObject({
    intent: 'send-preset',
    presetId: 'pdf.rewrite',
    selectionId: expect.any(String),
  });
});
it('PDF selection controls hide on clear, source replacement, revoke and disposal', async () => {
  renderSvelte(TextLayer, { pageIndex: 0, zoom: 1 });
  dragSelection();
  expect(screen.queryByText('Ask AI')).toBeNull();
  flushSync(() => entry.setAvailable(true));
  flushSync();
  dragSelection();
  await screen.findByRole('button', { name: 'Ask AI' });
  flushSync(() => annotationStore.getState().setTextSelection(null));
  flushSync();
  expect(screen.queryByText('Ask AI')).toBeNull();
  dragSelection();
  await screen.findByRole('button', { name: 'Ask AI' });
  flushSync(() => entry.setAvailable(false));
  flushSync();
  expect(screen.queryByText('Ask AI')).toBeNull();
  expect(requestAgent).not.toHaveBeenCalled();
});
it('the PDF ribbon has no Ask AI or Suggested prompts', async () => {
  // they moved into the agent dock (docs/spec/pdf-ai-entry.md; shell.md, Agent dock)
  renderSvelte(Ribbon, {});
  flushSync(() => entry.setAvailable(true));
  flushSync();
  await new Promise((resolve) => setTimeout(resolve, 50));
  flushSync();
  expect(screen.queryByText('Ask AI')).toBeNull();
  expect(screen.queryByText('Suggested prompts')).toBeNull();
  expect(document.querySelector('[data-testid^="pdf-ai-"]')).toBeNull();
});
it('PDF selection Ask AI follows live language and access', async () => {
  entry.setAvailable(true);
  renderSvelte(TextLayer, { pageIndex: 0, zoom: 1 });
  dragSelection();
  await screen.findByRole('button', { name: 'Ask AI' });
  await changeLanguage('de');
  flushSync();
  await waitFor(() => expect(screen.getByTestId('pdf-ai-selection')).toHaveAttribute('lang', 'de'));
  expect(screen.getByTestId('pdf-ai-preset-pdf.summarize')).toBeInTheDocument();
  flushSync(() => entry.dispose());
  flushSync();
  expect(screen.queryByTestId('pdf-ai-selection')).toBeNull();
  expect(requestAgent).not.toHaveBeenCalled();
});

it('PDF cancelled native drags do not expose a captured AI action', async () => {
  entry.setAvailable(true);
  renderSvelte(TextLayer, { pageIndex: 0, zoom: 1 });
  dragSelection();
  await screen.findByRole('button', { name: 'Ask AI' });
  const layer = screen.getByTestId('text-layer-0');
  fireEvent(
    layer,
    new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 144, clientY: 133 }),
  );
  flushSync();
  fireEvent(
    layer,
    new MouseEvent('pointermove', { bubbles: true, button: 0, clientX: 205, clientY: 133 }),
  );
  flushSync();
  fireEvent(layer, new MouseEvent('pointercancel', { bubbles: true, button: 0 }));
  flushSync();
  expect(annotationStore.getState().textSelection).toBeNull();
  expect(screen.queryByText('Ask AI')).toBeNull();
  expect(requestAgent).not.toHaveBeenCalled();
});
