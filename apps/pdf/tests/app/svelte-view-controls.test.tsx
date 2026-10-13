// SPDX-License-Identifier: Apache-2.0
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { SvelteFeature } from '@/app/components/SvelteFeature';
import SidebarResize from '@/web-svelte/SidebarResize.svelte';
import { i18next, initI18n } from '@/app/i18n';
import { useViewStore } from '@/app/stores/viewStore';
import { loadViewPreferences } from '@/app/preferences/view-preferences';

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('PDF sidebar resize is keyboard accessible, clamped and restored after reopen', async () => {
  await initI18n();
  vi.stubGlobal('innerWidth', 1000);
  useViewStore.setState({ sidebarWidth: 168 });
  function Resize() {
    const width = useViewStore((state) => state.sidebarWidth);
    return (
      <SvelteFeature
        component={SidebarResize}
        props={{ lang: 'en', width, onResize: useViewStore.getState().setSidebarWidth }}
      />
    );
  }
  const view = render(<Resize />);
  const divider = view.getByRole('separator', { name: i18next.t('view.resizeSidebar') });
  divider.focus();
  fireEvent.keyDown(divider, { key: 'ArrowRight' });
  expect(useViewStore.getState().sidebarWidth).toBe(178);
  fireEvent.keyDown(divider, { key: 'End' });
  expect(divider).toHaveAttribute('aria-valuenow', '320');
  expect(loadViewPreferences().sidebarWidth).toBe(320);
  vi.stubGlobal('innerWidth', 250);
  act(() => window.dispatchEvent(new Event('resize')));
  expect(useViewStore.getState().sidebarWidth).toBe(100);
  expect(divider).toHaveFocus();
});

it('PDF sidebar pointer cancellation restores width and releases its capture', async () => {
  await initI18n();
  const resize = vi.fn();
  const view = render(
    <SvelteFeature
      component={SidebarResize}
      props={{ lang: 'en', width: 168, onResize: resize }}
    />,
  );
  const divider = view.getByRole('separator');
  const capture = vi.fn();
  const release = vi.fn();
  Object.assign(divider, {
    setPointerCapture: capture,
    releasePointerCapture: release,
    hasPointerCapture: () => true,
  });
  const pointer = (type: string, x: number) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, { pointerId: 1, clientX: x, button: 0 });
    fireEvent(divider, event);
    flushSync();
  };
  pointer('pointerdown', 100);
  pointer('pointermove', 160);
  expect(resize).toHaveBeenLastCalledWith(228);
  pointer('pointercancel', 160);
  expect(resize).toHaveBeenLastCalledWith(168);
  expect(release).toHaveBeenCalledWith(1);
  expect(capture).toHaveBeenCalledWith(1);
});

it('PDF facing display updates live without replacing the focused control', async () => {
  await initI18n();
  const { default: ViewControls } = await import('@/web-svelte/ViewControls.svelte');
  const onFacing = vi.fn();
  const props = {
    lang: 'en',
    night: false,
    facing: false,
    disabled: false,
    onNight: vi.fn(),
    onFacing,
  };
  const view = render(<SvelteFeature component={ViewControls} props={props} />);
  const button = view.getByRole('button', { name: i18next.t('view.facingPages') });
  button.focus();
  fireEvent.click(button);
  expect(onFacing).toHaveBeenCalledWith(true);
  view.rerender(<SvelteFeature component={ViewControls} props={{ ...props, facing: true }} />);
  expect(button).toHaveAttribute('aria-pressed', 'true');
  expect(button).toHaveFocus();
});

it('PDF sidebar keeps the stored width while its frame has no layout width', async () => {
  await initI18n();
  // A hidden editor frame mounts before layout: its window reports no width.
  vi.stubGlobal('innerWidth', 0);
  useViewStore.setState({ sidebarWidth: 200 });
  localStorage.setItem('gladoffice-pdf-view-preferences', JSON.stringify({ sidebarWidth: 200 }));
  function Resize() {
    const width = useViewStore((state) => state.sidebarWidth);
    return (
      <SvelteFeature
        component={SidebarResize}
        props={{ lang: 'en', width, onResize: useViewStore.getState().setSidebarWidth }}
      />
    );
  }
  const view = render(<Resize />);
  expect(useViewStore.getState().sidebarWidth).toBe(200);
  expect(loadViewPreferences().sidebarWidth).toBe(200);
  // Once laid out, the stored width is still within bounds and is kept.
  vi.stubGlobal('innerWidth', 1000);
  act(() => window.dispatchEvent(new Event('resize')));
  expect(useViewStore.getState().sidebarWidth).toBe(200);
  expect(view.getByRole('separator')).toHaveAttribute('aria-valuenow', '200');
  expect(loadViewPreferences().sidebarWidth).toBe(200);
});

it('PDF sidebar resize subscribes to window resizes once, not on every width change', async () => {
  await initI18n();
  vi.stubGlobal('innerWidth', 1000);
  useViewStore.setState({ sidebarWidth: 168 });
  const add = vi.spyOn(window, 'addEventListener');
  const resize = vi.fn(useViewStore.getState().setSidebarWidth);
  function Resize() {
    const width = useViewStore((state) => state.sidebarWidth);
    return (
      <SvelteFeature component={SidebarResize} props={{ lang: 'en', width, onResize: resize }} />
    );
  }
  const view = render(<Resize />);
  const divider = view.getByRole('separator');
  const subscriptions = () => add.mock.calls.filter(([type]) => type === 'resize').length;
  expect(subscriptions()).toBe(1);
  resize.mockClear();
  for (let i = 0; i < 5; i++) fireEvent.keyDown(divider, { key: 'ArrowRight' });
  flushSync();
  expect(useViewStore.getState().sidebarWidth).toBe(218);
  expect(subscriptions()).toBe(1);
  // each key press reports its width once; nothing echoes it back
  expect(resize).toHaveBeenCalledTimes(5);
  add.mockRestore();
});
