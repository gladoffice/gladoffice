// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, within } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import ActionMenu from '@/web-svelte/ActionMenu.svelte';
import ActionMenuOnPage from './fixtures/ActionMenuOnPage.svelte';

const mounted: ReturnType<typeof mount>[] = [];
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component);
  document.body.replaceChildren();
  vi.restoreAllMocks();
});
function setup() {
  // jsdom has no popover implementation; emulate its synchronous close notification.
  vi.spyOn(HTMLElement.prototype, 'showPopover').mockImplementation(function (this: HTMLElement) {
    this.style.display = 'block';
  });
  vi.spyOn(HTMLElement.prototype, 'hidePopover').mockImplementation(function (this: HTMLElement) {
    this.dispatchEvent(Object.assign(new Event('beforetoggle'), { newState: 'closed' }));
    this.style.display = 'none';
  });
  const target = document.createElement('div');
  const launcher = document.createElement('button');
  document.body.append(launcher, target);
  launcher.focus();
  const chosen = vi.fn();
  const disabled = vi.fn();
  const component = mount(ActionMenu, {
    target,
    props: {
      entries: [
        { label: 'First', onSelect: chosen },
        { label: 'Disabled', onSelect: disabled, disabled: true },
        'separator',
        { label: 'Last', onSelect: chosen },
      ],
    },
  });
  mounted.push(component);
  flushSync(() => component.open(launcher));
  return { component, launcher, chosen, disabled, ui: within(target) };
}

it('PDF action menu moves through enabled items with arrow keys and runs the chosen one', () => {
  const { chosen, disabled, launcher, ui } = setup();
  const first = ui.getByRole('menuitem', { name: 'First' });
  const last = ui.getByRole('menuitem', { name: 'Last' });
  expect(first).toHaveFocus();
  expect(ui.getByRole('menuitem', { name: 'Disabled' })).toBeDisabled();
  expect(ui.getByRole('separator')).toBeInTheDocument();
  fireEvent.keyDown(first, { key: 'ArrowDown' });
  expect(last).toHaveFocus();
  fireEvent.keyDown(last, { key: 'ArrowDown' });
  expect(first).toHaveFocus();
  fireEvent.keyDown(first, { key: 'ArrowUp' });
  expect(last).toHaveFocus();
  fireEvent.keyDown(last, { key: 'Home' });
  expect(first).toHaveFocus();
  fireEvent.keyDown(first, { key: 'End' });
  expect(last).toHaveFocus();
  fireEvent.keyDown(last, { key: 'Enter' });
  expect(chosen).toHaveBeenCalledOnce();
  expect(disabled).not.toHaveBeenCalled();
  expect(ui.queryByRole('menu')).toBeNull();
  expect(launcher).toHaveFocus();
});

it('PDF action menu closes on Escape and returns focus to its launcher', () => {
  const { component, chosen, launcher, ui } = setup();
  const outsideKey = vi.fn();
  document.body.addEventListener('keydown', outsideKey);
  try {
    fireEvent.keyDown(ui.getByRole('menuitem', { name: 'First' }), { key: 'Escape' });
    expect(ui.queryByRole('menu')).toBeNull();
    expect(launcher).toHaveFocus();
    expect(outsideKey).not.toHaveBeenCalled();
    expect(chosen).not.toHaveBeenCalled();
    flushSync(() => component.open({ x: 10, y: 20 }));
    fireEvent.keyDown(ui.getByRole('menuitem', { name: 'First' }), { key: 'Tab' });
    expect(ui.queryByRole('menu')).toBeNull();
    expect(launcher).toHaveFocus();
  } finally {
    document.body.removeEventListener('keydown', outsideKey);
  }
});

it('PDF action menu keeps its presses from the page under it', () => {
  vi.spyOn(HTMLElement.prototype, 'showPopover').mockImplementation(function (this: HTMLElement) {
    this.style.display = 'block';
  });
  vi.spyOn(HTMLElement.prototype, 'hidePopover').mockImplementation(function (this: HTMLElement) {
    this.dispatchEvent(Object.assign(new Event('beforetoggle'), { newState: 'closed' }));
  });
  const target = document.createElement('div');
  document.body.append(target);
  const chosen = vi.fn();
  const onPagePress = vi.fn();
  const component = mount(ActionMenuOnPage, {
    target,
    props: { entries: [{ label: 'Save image as…', onSelect: chosen }], onPagePress },
  });
  mounted.push(component);
  flushSync(() => component.open({ x: 10, y: 20 }));
  const item = within(target).getByRole('menuitem', { name: 'Save image as…' });
  fireEvent.pointerDown(item, { button: 0 });
  fireEvent.pointerUp(item, { button: 0 });
  fireEvent.contextMenu(item);
  fireEvent.click(item);
  expect(onPagePress).not.toHaveBeenCalled();
  expect(chosen).toHaveBeenCalledOnce();
  // the page itself still hears its own presses
  fireEvent.pointerDown(within(target).getByTestId('page-under-menu'), { button: 0 });
  expect(onPagePress).toHaveBeenCalledWith('pointerdown');
});
