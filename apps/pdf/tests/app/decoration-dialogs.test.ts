// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { initI18n, changeLanguage } from '@/app/i18n.svelte';
import WatermarkDialog from '@/app/components/dialogs/WatermarkDialog.svelte';
import HeaderFooterDialog from '@/app/components/dialogs/HeaderFooterDialog.svelte';
import PageNumbersDialog from '@/app/components/dialogs/PageNumbersDialog.svelte';
import { decorationActions, type DecorationActionGuard } from '@/app/document/decoration-actions';
import type { WatermarkSpec, HeaderFooterSpec, PageNumberSpec } from '@/engine/pdfium/decorations';
import { documentStore } from '@/app/stores/documentStore';

const mounted: ReturnType<typeof mount>[] = [];
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  await documentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await makeFixture('two-pages') });
});
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component);
  document.body.replaceChildren();
  vi.restoreAllMocks();
  documentStore.getState().close();
});
const dialogs = {
  watermark: WatermarkDialog,
  headerFooter: HeaderFooterDialog,
  pageNumbers: PageNumbersDialog,
};
for (const kind of ['watermark', 'headerFooter', 'pageNumbers'] as const) {
  it.each(['cancel', 'dispose', 'document'] as const)(
    `PDF ${kind} insertion captures its source and aborts pending ${kind} on %s`,
    async (reason) => {
      let resolve!: (result: boolean) => void;
      let guard: DecorationActionGuard | undefined;
      const submit = vi
        .spyOn(decorationActions, kind)
        .mockImplementation(
          (
            _spec: WatermarkSpec | HeaderFooterSpec | PageNumberSpec,
            current?: DecorationActionGuard,
          ) => {
            guard = current;
            return new Promise<boolean>((done) => {
              resolve = done;
            });
          },
        );
      const onClose = vi.fn();
      const view = mount(dialogs[kind], {
        target: document.body,
        props: { onClose },
      });
      mounted.push(view);
      flushSync();
      const apply = screen.getByRole('button', { name: 'Apply' });
      fireEvent.click(apply);
      fireEvent.click(apply);
      flushSync();
      expect(submit).toHaveBeenCalledTimes(1);
      expect(guard!.document).toBe(documentStore.getState().doc);
      expect(apply).toBeDisabled();
      if (reason === 'cancel') fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      if (reason === 'dispose') {
        await unmount(view);
        mounted.splice(mounted.indexOf(view), 1);
      }
      if (reason === 'document') documentStore.getState().close();
      await waitFor(() => expect(guard!.signal!.aborted).toBe(true));
      resolve(true);
      await Promise.resolve();
      flushSync();
      expect(onClose).toHaveBeenCalledTimes(reason === 'cancel' ? 1 : 0);
    },
  );
}
