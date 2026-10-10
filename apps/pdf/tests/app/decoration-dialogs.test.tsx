// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { initI18n, changeLanguage } from '@/app/i18n';
import { WatermarkDialog } from '@/app/components/dialogs/WatermarkDialog';
import { HeaderFooterDialog } from '@/app/components/dialogs/HeaderFooterDialog';
import { decorationActions, type DecorationActionGuard } from '@/app/document/decoration-actions';
import type { WatermarkSpec, HeaderFooterSpec } from '@/engine/pdfium/decorations';
import { useDocumentStore } from '@/app/stores/documentStore';

beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  await useDocumentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await makeFixture('two-pages') });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useDocumentStore.getState().close();
});
for (const kind of ['watermark', 'headerFooter'] as const) {
  it.each(['cancel', 'dispose', 'document'] as const)(
    `PDF ${kind} insertion captures its source and aborts pending ${kind} on %s`,
    async (reason) => {
      let resolve!: (result: boolean) => void;
      let guard: DecorationActionGuard | undefined;
      const submit = vi
        .spyOn(decorationActions, kind)
        .mockImplementation(
          (_spec: WatermarkSpec | HeaderFooterSpec, current?: DecorationActionGuard) => {
            guard = current;
            return new Promise<boolean>((done) => {
              resolve = done;
            });
          },
        );
      const onClose = vi.fn();
      const view = render(
        kind === 'watermark' ? (
          <WatermarkDialog onClose={onClose} />
        ) : (
          <HeaderFooterDialog onClose={onClose} />
        ),
      );
      const apply = screen.getByRole('button', { name: 'Apply' });
      fireEvent.click(apply);
      fireEvent.click(apply);
      expect(submit).toHaveBeenCalledTimes(1);
      expect(guard!.document).toBe(useDocumentStore.getState().doc);
      expect(apply).toBeDisabled();
      if (reason === 'cancel') fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      if (reason === 'dispose') view.unmount();
      if (reason === 'document') useDocumentStore.getState().close();
      await waitFor(() => expect(guard!.signal!.aborted).toBe(true));
      resolve(true);
      await Promise.resolve();
      expect(onClose).toHaveBeenCalledTimes(reason === 'cancel' ? 1 : 0);
    },
  );
}
