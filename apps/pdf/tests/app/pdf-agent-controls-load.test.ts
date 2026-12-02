// SPDX-License-Identifier: Apache-2.0
// docs/spec/ai.md, The AI mark; docs/spec/quality.md, Bug reports: a failed load of the Ask AI
// controls hides them without a toast and is kept for the next report.
import { expect, it, vi } from 'vitest';
import { lastUncaughtError } from '@gladoffice/platform/error-report';
import { loadPdfAgentControls } from '@/app/components/ai/pdf-agent-entry';

vi.mock('@/app/components/ai/PdfAgentControls.svelte', () => {
  throw new Error('controls offline');
});

it('a failed load of the PDF Ask AI controls is kept for Report on GitHub', async () => {
  const failure = await loadPdfAgentControls().then(
    () => undefined,
    (error: unknown) => error as Error,
  );
  expect(failure).toBeInstanceOf(Error);
  // the very error the load failed with (Vitest wraps the module's own message)
  expect(lastUncaughtError()?.message).toBe(failure!.message);
});
