// SPDX-License-Identifier: Apache-2.0
import { flushSync } from 'svelte';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import { afterEach, expect, it, vi } from 'vitest';
import Ribbon from '@/app/components/ribbon/Ribbon.svelte';
import { changeLanguage, initI18n, t } from '@/app/i18n.svelte';
import { createCjkPreferences, installCjkPreferences } from '@/app/preferences/cjk-region';
import { getCjkRegion, setCjkRegion } from '@/engine/text/config';
import CjkRegionMenu from '@/web-svelte/CjkRegionMenu.svelte';

let release: (() => void) | undefined;
const originalShow = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
afterEach(async () => {
  await cleanupSvelte();
  release?.();
  release = undefined;
  vi.restoreAllMocks();
  setCjkRegion('SC');
  for (const [key, descriptor] of [
    ['showModal', originalShow],
    ['close', originalClose],
  ] as const) {
    if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, key, descriptor);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, key);
  }
});

it('PDF Svelte file controls preserve preference and focus across live language changes', async () => {
  await initI18n();
  await changeLanguage('en');
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value() {
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value() {
      this.removeAttribute('open');
    },
  });
  const preferences = createCjkPreferences('en', { storage: null });
  release = installCjkPreferences(preferences);
  const view = renderSvelte(Ribbon, {});
  const trigger = view.getByRole('button', { name: 'File' });
  fireEvent.click(trigger);
  flushSync();
  fireEvent.click(await view.findByRole('menuitem', { name: t('file.cjkRegion') }));
  flushSync();
  const select = await view.findByRole('combobox');
  expect(select).toHaveFocus();
  // the shared Select (docs/spec/shell.md, Selects are our own): open the list, pick JP
  fireEvent.click(select);
  flushSync();
  fireEvent.click(view.getByRole('option', { name: t('file.cjkJP') }));
  flushSync();
  await waitFor(() => expect(preferences.getSnapshot()).toBe('JP'));
  expect(getCjkRegion()).toBe('JP');
  await changeLanguage('zh-TW');
  preferences.setLanguage('zh-TW');
  flushSync();
  expect(view.getByRole('combobox')).toBe(select);
  expect(select).toHaveFocus();
  expect(select).toHaveValue('JP');
  expect(view.getByRole('dialog')).toHaveAccessibleName(t('file.cjkRegion'));
  expect(getCjkRegion()).toBe('JP');
  fireEvent(view.getByRole('dialog'), new Event('cancel', { cancelable: true }));
  flushSync();
  await waitFor(() => expect(view.queryByRole('dialog')).toBeNull());
  expect(trigger).toHaveFocus();
  preferences.dispose();
});

it('PDF file menu uses logical placement in LTR and RTL without changing keyboard routes', async () => {
  await initI18n();
  const originalDir = document.documentElement.dir;
  try {
    for (const [lang, dir] of [
      ['en', 'ltr'],
      ['ar', 'rtl'],
    ] as const) {
      await changeLanguage(lang);
      document.documentElement.dir = dir;
      const view = renderSvelte(Ribbon, {});
      const trigger = within(
        view.container.querySelector<HTMLElement>('.pdf-file-menu')!,
      ).getByRole('button', { name: lang === 'en' ? 'File' : /./ });
      // jsdom has no layout; the browser matrix checks actual top-layer geometry.
      trigger.style.direction = dir;
      vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue({
        left: 400,
        right: 470,
        top: 26,
        bottom: 54,
        width: 70,
        height: 28,
      } as DOMRect);
      const panel = view.container.querySelector<HTMLElement>('.gladoffice-file-menu-panel')!;
      Object.defineProperty(panel, 'offsetWidth', { value: 230 });
      fireEvent.click(trigger);
      flushSync();
      const menu = await view.findByRole('menu');
      expect(menu.getAttribute('popover')).toBe('manual');
      expect(menu.style.left).toBe(dir === 'ltr' ? '400px' : '240px');
      expect(menu.style.top).toBe('58px');
      const enabled = view
        .getAllByRole('menuitem')
        .filter((item) => !item.hasAttribute('disabled'));
      expect(enabled[0]).toHaveFocus();
      fireEvent.keyDown(enabled[0]!, { key: 'ArrowDown' });
      flushSync();
      expect(enabled[1]).toHaveFocus();
      fireEvent.keyDown(enabled[1]!, { key: 'ArrowUp' });
      flushSync();
      expect(enabled[0]).toHaveFocus();
      fireEvent.keyDown(enabled[0]!, { key: 'Escape' });
      flushSync();
      await waitFor(() => expect(view.queryByRole('menu')).toBeNull());
      expect(trigger).toHaveFocus();
      await view.unmount();
    }
  } finally {
    document.documentElement.dir = originalDir;
  }
});

it('PDF CJK dialog closes on a backdrop click but not on a click in its padding', async () => {
  await initI18n();
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value() {
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value() {
      this.removeAttribute('open');
    },
  });
  const onClose = vi.fn();
  const view = renderSvelte(CjkRegionMenu, {
    preference: 'auto',
    onPreference: vi.fn(),
    onClose,
  });
  const dialog = view.getByRole('dialog');
  vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue({
    left: 100,
    top: 100,
    right: 400,
    bottom: 300,
  } as DOMRect);
  // A click on the dialog's own padding targets the dialog element too.
  fireEvent.click(dialog, { clientX: 105, clientY: 105 });
  flushSync();
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(dialog, { clientX: 20, clientY: 20 });
  flushSync();
  expect(onClose).toHaveBeenCalledOnce();
});
