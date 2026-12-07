// SPDX-License-Identifier: Apache-2.0
// docs/spec/ai.md, The AI mark: the mark is decorative, so a failed load of it never hides an
// AI control and never shows a toast.
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { flushSync } from 'svelte';
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/dom';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { makeFixture } from '../engine/helpers/fixtures';
import { initI18n, changeLanguage } from '@/app/i18n.svelte';
import type { AgentHostPort } from '@gladoffice/platform';
import {
  getPdfAgentEntry,
  installPdfAgentEntry,
  loadPdfAgentControls,
} from '@/app/components/ai/pdf-agent-entry';

const toasts = vi.hoisted(() => vi.fn());
vi.mock('@gladoffice/ui/toast-bus', async (original) => ({
  ...(await original<typeof import('@gladoffice/ui/toast-bus')>()),
  showToast: toasts,
}));
vi.mock('@gladoffice/ui/svelte/AiMark.svelte', () => {
  throw new Error('offline');
});

let surface: ReturnType<typeof createPdfAgentSurface>;
let entry: ReturnType<typeof installPdfAgentEntry>;
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  await documentStore.getState().openBytes({ name: 'mark.pdf', bytes: await makeFixture('text') });
  viewStore.setState({ tool: 'select', tab: 'home', ribbonCollapsed: false });
  surface = createPdfAgentSurface();
  entry = installPdfAgentEntry({
    surface,
    sessionId: 'mark',
    host: { requestAgent: vi.fn() } as unknown as AgentHostPort,
  });
});
afterEach(async () => {
  await cleanupSvelte();
  entry.dispose();
  surface.dispose();
  documentStore.getState().close();
});

it('PDF Ask AI on a selection and its presets appear without the AI mark when the mark cannot load', async () => {
  flushSync(() => entry.setAvailable(true));
  // the selection's controls, as PdfSelectionAiHost mounts them
  const { default: PdfAgentControls } = await loadPdfAgentControls();
  renderSvelte(PdfAgentControls, { entry: getPdfAgentEntry(), language: 'en' });
  // the controls' labels load first (slow under load)
  await screen.findByTestId('pdf-ai-selection', {}, { timeout: 15_000 });
  await vi.dynamicImportSettled();
  flushSync();
  expect(screen.getByRole('button', { name: 'Ask AI' })).toBeInTheDocument();
  expect(screen.getByText('Suggested prompts')).toBeInTheDocument();
  expect(screen.getByTestId('pdf-ai-preset-pdf.summarize')).toBeInTheDocument();
  await waitFor(() =>
    expect(
      document.querySelector('[data-testid="pdf-ai-selection"] [aria-hidden="true"]'),
    ).toBeNull(),
  );
  expect(document.querySelector('.gladoffice-ai-mark')).toBeNull();
  expect(toasts).not.toHaveBeenCalled();
});
