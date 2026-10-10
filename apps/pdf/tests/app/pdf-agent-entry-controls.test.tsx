// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Tooltip } from 'radix-ui';
import { TextLayer } from '@/app/components/stage/TextLayer';
import { Ribbon } from '@/app/components/ribbon/Ribbon';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { useViewStore } from '@/app/stores/viewStore';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { makeFixture } from '../engine/helpers/fixtures';
import { selectionRects } from '@/engine/pdfium/textsel';
import { rectToDevice } from '@/engine/pdfium/coords';
import { initI18n, changeLanguage } from '@/app/i18n';
import type { AgentHostPort } from '@gladoffice/platform';
import { installPdfAgentEntry } from '@/app/components/ai/pdf-agent-entry';

let surface: ReturnType<typeof createPdfAgentSurface>;
let entry: ReturnType<typeof installPdfAgentEntry>;
const requestAgent = vi.fn();
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  await useDocumentStore
    .getState()
    .openBytes({ name: 'entry.pdf', bytes: await makeFixture('text') });
  useViewStore.setState({ tool: 'select', tab: 'home', ribbonCollapsed: false });
  surface = createPdfAgentSurface({ sessionId: 'entry' });
  entry = installPdfAgentEntry({
    surface,
    sessionId: 'entry',
    host: { requestAgent } as unknown as AgentHostPort,
  });
  requestAgent.mockReset();
});
afterEach(() => {
  cleanup();
  entry.dispose();
  surface.dispose();
  useDocumentStore.getState().close();
  useAnnotationStore.getState().setTextSelection(null);
  vi.restoreAllMocks();
});
function dragSelection() {
  const layer = screen.getByTestId('text-layer-0');
  Object.defineProperty(layer, 'setPointerCapture', { configurable: true, value: vi.fn() });
  const doc = useDocumentStore.getState().doc!;
  const point = (index: number) => {
    const r = rectToDevice(doc, 0, selectionRects(doc, 0, index, 1)[0]!, 1);
    return { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
  };
  fireEvent(layer, new MouseEvent('pointerdown', { bubbles: true, button: 0, ...point(6) }));
  fireEvent(layer, new MouseEvent('pointermove', { bubbles: true, button: 0, ...point(13) }));
  fireEvent(layer, new MouseEvent('pointerup', { bubbles: true, button: 0, ...point(13) }));
}
it('PDF native selection Ask AI preserves captured text after focus without sending', async () => {
  await entry.surface.setAccess({ generation: 1, available: true });
  render(
    <>
      <TextLayer pageIndex={0} zoom={1} />
      <input aria-label="Composer fixture" />
    </>,
  );
  dragSelection();
  const ask = await screen.findByRole('button', { name: 'Ask AI' });
  expect(requestAgent).not.toHaveBeenCalled();
  fireEvent.pointerDown(ask, { button: 0 });
  screen.getByRole('textbox').focus();
  fireEvent.click(ask);
  expect(requestAgent).toHaveBeenCalledTimes(1);
  const request = requestAgent.mock.calls[0]![0];
  expect(request).toMatchObject({
    intent: 'compose',
    sessionId: 'entry',
    selectionId: expect.any(String),
  });
  const context = await entry.surface.inspect({
    sessionId: 'entry',
    requestId: 'context',
    selectionId: request.selectionId,
  });
  expect(context.ok && context.value.document).toBe('One True');
  expect(useDocumentStore.getState().dirty).toBe(false);
});
it('PDF preset opening prepares nothing remotely and an explicit preset sends once', async () => {
  await entry.surface.setAccess({ generation: 1, available: true });
  render(<TextLayer pageIndex={0} zoom={1} />);
  dragSelection();
  const presets = await screen.findByText('Suggested prompts');
  fireEvent.click(presets);
  expect(requestAgent).not.toHaveBeenCalled();
  const rewrite = screen.getByRole('button', { name: 'Rewrite selection' });
  fireEvent.pointerDown(rewrite, { button: 0 });
  fireEvent.click(rewrite);
  expect(requestAgent).toHaveBeenCalledTimes(1);
  expect(requestAgent.mock.calls[0]![0]).toMatchObject({
    intent: 'send-preset',
    presetId: 'pdf.rewrite',
    selectionId: expect.any(String),
  });
});
it('PDF selection controls hide on clear, source replacement, revoke and disposal', async () => {
  render(<TextLayer pageIndex={0} zoom={1} />);
  dragSelection();
  expect(screen.queryByText('Ask AI')).toBeNull();
  await act(() => entry.surface.setAccess({ generation: 1, available: true }));
  dragSelection();
  await screen.findByRole('button', { name: 'Ask AI' });
  act(() => useAnnotationStore.getState().setTextSelection(null));
  expect(screen.queryByText('Ask AI')).toBeNull();
  dragSelection();
  await screen.findByRole('button', { name: 'Ask AI' });
  await act(() => entry.surface.setAccess({ generation: 2, available: false }));
  expect(screen.queryByText('Ask AI')).toBeNull();
  expect(requestAgent).not.toHaveBeenCalled();
});
it('PDF ribbon has one-click document presets and follows live language and access', async () => {
  render(
    <Tooltip.Provider>
      <Ribbon />
    </Tooltip.Provider>,
  );
  expect(screen.queryByTestId('pdf-ai-ribbon')).toBeNull();
  await act(() => entry.surface.setAccess({ generation: 1, available: true }));
  await screen.findByTestId('pdf-ai-ribbon');
  fireEvent.click(screen.getByText('Suggested prompts'));
  fireEvent.click(screen.getByRole('button', { name: 'Summarize' }));
  expect(requestAgent).toHaveBeenCalledTimes(1);
  expect(requestAgent.mock.calls[0]![0]).toMatchObject({
    presetId: 'pdf.summarize',
    intent: 'send-preset',
  });
  expect(requestAgent.mock.calls[0]![0]).not.toHaveProperty('selectionId');
  await act(() => changeLanguage('de'));
  await waitFor(() => expect(screen.getByTestId('pdf-ai-ribbon')).toHaveAttribute('lang', 'de'));
  expect(screen.getByTestId('pdf-ai-preset-pdf.summarize')).toBeInTheDocument();
  expect(requestAgent).toHaveBeenCalledTimes(1);
  act(() => entry.dispose());
  expect(screen.queryByTestId('pdf-ai-ribbon')).toBeNull();
});

it('PDF cancelled native drags do not expose a captured AI action', async () => {
  await entry.surface.setAccess({ generation: 1, available: true });
  render(<TextLayer pageIndex={0} zoom={1} />);
  dragSelection();
  await screen.findByRole('button', { name: 'Ask AI' });
  const layer = screen.getByTestId('text-layer-0');
  fireEvent(
    layer,
    new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 144, clientY: 133 }),
  );
  fireEvent(
    layer,
    new MouseEvent('pointermove', { bubbles: true, button: 0, clientX: 205, clientY: 133 }),
  );
  fireEvent(layer, new MouseEvent('pointercancel', { bubbles: true, button: 0 }));
  expect(useAnnotationStore.getState().textSelection).toBeNull();
  expect(screen.queryByText('Ask AI')).toBeNull();
  expect(requestAgent).not.toHaveBeenCalled();
});
