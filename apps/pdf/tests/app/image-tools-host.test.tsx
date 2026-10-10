// SPDX-License-Identifier: Apache-2.0
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Dialogs } from '@/app/components/dialogs/Dialogs';
import { useUiStore } from '@/app/stores/uiStore';
import { initI18n } from '@/app/i18n';
const captured = vi.hoisted(() => ({ target: undefined as unknown, props: undefined as any }));
vi.mock('@/app/components/dialogs/QuickSignDialog', () => ({
  QuickSignDialog: ({ target }: any) => {
    captured.target = target;
    return <div>Signature chooser</div>;
  },
}));
vi.mock('@/app/components/SvelteFeature', () => ({
  SvelteFeature: ({ props }: any) => {
    captured.props = props;
    return <div>{props.labels?.title}</div>;
  },
}));
beforeEach(async () => {
  await initI18n();
  captured.target = undefined;
  captured.props = undefined;
});
afterEach(() => {
  cleanup();
  useUiStore.getState().closeDialog();
});
it('PDF signature dialogs retain the captured field target', () => {
  const target = { document: {}, field: { pageIndex: 0, index: 1 } };
  useUiStore.getState().openDialog('quickSign', { target });
  render(<Dialogs />);
  expect(screen.getByText('Signature chooser')).toBeInTheDocument();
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
  useUiStore.getState().openDialog('imageTools' as any, { session, mode: 'crop' });
  render(<Dialogs />);
  expect(screen.getByText('Crop image')).toBeInTheDocument();
  expect(captured.props.session).toBe(session);
  captured.props.onClose();
  expect(useUiStore.getState().dialog).toBeNull();
});
