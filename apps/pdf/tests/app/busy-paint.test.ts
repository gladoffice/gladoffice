// SPDX-License-Identifier: Apache-2.0
// A long PDF read (Print, exports) shows its busy overlay at once and lets a frame paint it before
// the work starts (docs/spec/shell.md, Long actions give immediate, visible progress).
import { describe, expect, it, beforeAll, vi } from 'vitest';

const events: string[] = [];
vi.mock('@gladoffice/platform/yield-to-main', async (original) => ({
  ...(await original<typeof import('@gladoffice/platform/yield-to-main')>()),
  nextPaint: vi.fn(async () => {
    events.push('paint');
  }),
}));

import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import { readDocument } from '@/app/document/runDocumentOp';
import { initI18n } from '@/app/i18n.svelte';

describe('PDF busy overlay', () => {
  beforeAll(async () => {
    await initI18n();
    await documentStore
      .getState()
      .openBytes({ name: 'two.pdf', bytes: await makeFixture('two-pages') });
  });

  it('a PDF read paints its busy overlay before its work starts', async () => {
    events.length = 0;
    await readDocument('print', () => {
      events.push(`work:${uiStore.getState().busy}`);
    });
    expect(events).toEqual(['paint', 'work:print']);
    expect(uiStore.getState().busy).toBeNull();
  });
});
