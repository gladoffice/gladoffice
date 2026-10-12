// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FileMenu } from '@/app/components/ribbon/FileMenu';
import { changeLanguage, i18next, initI18n } from '@/app/i18n';
import { createCjkPreferences, installCjkPreferences } from '@/app/preferences/cjk-region';
import { getCjkRegion, setCjkRegion } from '@/engine/text/config';
import { SvelteFeature } from '@/app/components/SvelteFeature';
import CjkRegionMenu from '@/web-svelte/CjkRegionMenu.svelte';

let release: (() => void) | undefined;
const originalShow = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
afterEach(() => {
  cleanup();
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
  const view = render(<FileMenu />);
  const trigger = view.getByRole('button', { name: 'File' });
  fireEvent.click(trigger);
  fireEvent.click(await view.findByRole('menuitem', { name: i18next.t('file.cjkRegion') }));
  const select = await view.findByRole('combobox');
  expect(select).toHaveFocus();
  fireEvent.change(select, { target: { value: 'JP' } });
  await waitFor(() => expect(preferences.getSnapshot()).toBe('JP'));
  expect(getCjkRegion()).toBe('JP');
  await act(async () => {
    await changeLanguage('zh-TW');
    preferences.setLanguage('zh-TW');
  });
  expect(view.getByRole('combobox')).toBe(select);
  expect(select).toHaveFocus();
  expect(select).toHaveValue('JP');
  expect(view.getByRole('dialog')).toHaveAccessibleName(i18next.t('file.cjkRegion'));
  expect(getCjkRegion()).toBe('JP');
  fireEvent(view.getByRole('dialog'), new Event('cancel', { cancelable: true }));
  await waitFor(() => expect(view.queryByRole('dialog')).toBeNull());
  expect(trigger).toHaveFocus();
  preferences.dispose();
});

it('PDF file menu uses logical placement in LTR and RTL without changing keyboard routes', async () => {
  await initI18n();
  const originalDir = document.documentElement.dir;
  const stylesheet = document.createElement('style');
  try {
    for (const [lang, dir] of [
      ['en', 'ltr'],
      ['ar', 'rtl'],
    ] as const) {
      await changeLanguage(lang);
      document.documentElement.dir = dir;
      const view = render(<FileMenu />);
      const trigger = view.getByRole('button', { name: lang === 'en' ? 'File' : /./ });
      fireEvent.click(trigger);
      const menu = await view.findByRole('menu');
      // Vitest omits extracted CSS. Apply the real compiled component stylesheet,
      // scoped to the production wrapper, plus its shared base declarations.
      const scope = [...view.container.querySelector('.pdf-file-menu')!.classList].find((name) =>
        name.startsWith('svelte-'),
      )!;
      const source = readFileSync('src/web-svelte/PdfFileMenu.svelte', 'utf8');
      const css = compile(source, { cssHash: () => scope }).css!.code;
      stylesheet.textContent = readFileSync('../../packages/ui/src/file-menu.css', 'utf8') + css;
      document.head.append(stylesheet);
      const style = getComputedStyle(menu);
      expect(style.left).toBe('auto');
      expect(style.insetInlineStart).toBe('0px');
      const enabled = view
        .getAllByRole('menuitem')
        .filter((item) => !item.hasAttribute('disabled'));
      expect(enabled[0]).toHaveFocus();
      fireEvent.keyDown(enabled[0]!, { key: 'ArrowDown' });
      expect(enabled[1]).toHaveFocus();
      fireEvent.keyDown(enabled[1]!, { key: 'ArrowUp' });
      expect(enabled[0]).toHaveFocus();
      fireEvent.keyDown(enabled[0]!, { key: 'Escape' });
      await waitFor(() => expect(view.queryByRole('menu')).toBeNull());
      expect(trigger).toHaveFocus();
      view.unmount();
    }
  } finally {
    stylesheet.remove();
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
  const view = render(
    <SvelteFeature
      component={CjkRegionMenu}
      props={{ lang: 'en', preference: 'auto', onPreference: vi.fn(), onClose }}
    />,
  );
  const dialog = view.getByRole('dialog');
  vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue({
    left: 100,
    top: 100,
    right: 400,
    bottom: 300,
  } as DOMRect);
  // A click on the dialog's own padding targets the dialog element too.
  fireEvent.click(dialog, { clientX: 105, clientY: 105 });
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(dialog, { clientX: 20, clientY: 20 });
  expect(onClose).toHaveBeenCalledOnce();
});
