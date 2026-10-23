// SPDX-License-Identifier: Apache-2.0
import { fireEvent, screen } from '@testing-library/dom';
import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import type QuickSignDialog from '@/app/components/dialogs/QuickSignDialog.svelte';
import type ImageTools from '@/web-svelte/ImageTools.svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Dialogs from '@/app/components/dialogs/Dialogs.svelte';
import { useUiStore } from '@/app/stores/uiStore';
import { initI18n } from '@/app/i18n';
const mounted: ReturnType<typeof mount>[] = [];
const captured = vi.hoisted(() => ({
  target: undefined as unknown,
  props: undefined as ComponentProps<typeof ImageTools> | undefined,
}));
vi.mock('@/app/components/dialogs/QuickSignDialog.svelte', async (importOriginal) => {
  const original = await importOriginal<{ default: typeof QuickSignDialog }>();
  return {
    default: (...args: Parameters<typeof QuickSignDialog>) => {
      captured.target = args[1].target;
      return original.default(...args);
    },
  };
});
vi.mock('@/web-svelte/ImageTools.svelte', async (importOriginal) => {
  const original = await importOriginal<{ default: typeof ImageTools }>();
  return {
    default: (...args: Parameters<typeof ImageTools>) => {
      captured.props = args[1];
      return original.default(...args);
    },
  };
});
function setup() {
  mounted.push(mount(Dialogs, { target: document.body }));
  flushSync();
}
beforeEach(async () => {
  await initI18n();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    clearRect() {},
  } as unknown as CanvasRenderingContext2D);
  captured.target = undefined;
  captured.props = undefined;
});
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component);
  document.body.replaceChildren();
  vi.restoreAllMocks();
  useUiStore.getState().closeDialog();
});
it('PDF signature dialogs retain the captured field target', () => {
  const target = { document: {}, field: { pageIndex: 0, index: 1 } };
  useUiStore.getState().openDialog('quickSign', { target });
  setup();
  expect(screen.getByTestId('quicksign-dialog')).toBeInTheDocument();
  expect(captured.target).toBe(target);
});
it('PDF image dialogs bind the exact captured session and localized mode', () => {
  const session = {
    isCurrent: () => true,
    load: async () => null,
    preview: () => null,
    apply: () => false,
    dispose: vi.fn(),
  };
  useUiStore.getState().openDialog('imageTools', { session, mode: 'crop' });
  setup();
  expect(screen.getByText('Crop image')).toBeInTheDocument();
  expect(captured.props!.session).toBe(session);
  flushSync(() => fireEvent.click(screen.getByRole('button', { name: 'Cancel' })));
  expect(useUiStore.getState().dialog).toBeNull();
});
