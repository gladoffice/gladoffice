// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import { changeLanguage, initI18n } from '@/app/i18n.svelte';
import DecorationSelection from '@/web-svelte/DecorationSelection.svelte';
import { createComponentProps } from '@gladoffice/ui/svelte/component-props';
import type { DecorationSelectionProps } from '@/web-svelte/decoration-selection';

const mounted: ReturnType<typeof mount>[] = [];
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
});
afterEach(async () => {
  for (const item of mounted.splice(0)) await unmount(item);
  document.body.replaceChildren();
});
function setup(overrides: Partial<DecorationSelectionProps> = {}) {
  const target = document.createElement('div');
  document.body.append(target);
  const props = createComponentProps<DecorationSelectionProps>({
    documentKey: {},
    lang: 'en',
    zoom: 2,
    selectedId: null,
    canRemove: true,
    regions: [
      { groupId: 'one', kind: 'watermark', pageIndex: 0, left: 10, top: 20, width: 40, height: 30 },
    ],
    onSelect: vi.fn(),
    onRemove: vi.fn(async () => true),
    ...overrides,
  });
  const component = mount(DecorationSelection, { target, props });
  mounted.push(component);
  flushSync();
  return { props, component, ui: within(target) };
}
it('PDF decoration selection maps zoomed bounds and supports keyboard selection and removal', async () => {
  const { ui, props } = setup();
  const member = ui.getByRole('button', { name: 'Watermark' });
  expect(member).toHaveStyle({ left: '20px', top: '40px', width: '80px', height: '60px' });
  fireEvent.click(member);
  expect(props.onSelect).toHaveBeenCalledWith('one');
  flushSync(() => {
    props.selectedId = 'one';
  });
  expect(member).toHaveAttribute('aria-pressed', 'true');
  fireEvent.keyDown(member, { key: 'Delete', isComposing: true });
  expect(props.onRemove).not.toHaveBeenCalled();
  fireEvent.keyDown(member, { key: 'Delete' });
  await waitFor(() => expect(props.onSelect).toHaveBeenLastCalledWith(null));
  expect(props.onRemove).toHaveBeenCalledWith('one', expect.any(AbortSignal));
});
it.each(['document', 'permission', 'dispose'] as const)(
  'PDF decoration selection aborts pending work on %s changes',
  async (reason) => {
    let resolve!: (ok: boolean) => void;
    const onRemove = vi.fn<DecorationSelectionProps['onRemove']>(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const { ui, props, component } = setup({ selectedId: 'one', onRemove });
    fireEvent.click(ui.getByRole('button', { name: 'Remove' }));
    flushSync();
    expect(ui.getByRole('button', { name: 'Remove' })).toBeDisabled();
    if (reason === 'document')
      flushSync(() => {
        props.documentKey = {};
      });
    if (reason === 'permission')
      flushSync(() => {
        props.canRemove = false;
      });
    if (reason === 'dispose') {
      await unmount(component);
      mounted.splice(mounted.indexOf(component), 1);
    }
    expect(onRemove.mock.calls[0]![1].aborted).toBe(true);
    resolve(true);
    await Promise.resolve();
    flushSync();
    expect(props.onSelect).not.toHaveBeenCalled();
  },
);
it('PDF decoration selection keeps the selected group while switching language and supports Escape', async () => {
  const { ui, props } = setup({ selectedId: 'one' });
  await changeLanguage('ar');
  flushSync(() => {
    props.lang = 'ar';
  });
  expect(ui.getByTestId('decoration-selection')).toHaveAttribute('dir', 'rtl');
  expect(ui.getByTestId('decoration-member')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.keyDown(ui.getByTestId('decoration-member'), { key: 'Escape' });
  expect(props.onSelect).toHaveBeenCalledWith(null);
  expect(props.onRemove).not.toHaveBeenCalled();
});

it('PDF decoration selection cannot remove a group without current permission', () => {
  const { ui, props } = setup({ selectedId: 'one', canRemove: false });
  expect(ui.getByRole('button', { name: 'Remove' })).toBeDisabled();
  fireEvent.keyDown(ui.getByTestId('decoration-member'), { key: 'Delete' });
  expect(props.onRemove).not.toHaveBeenCalled();
});
