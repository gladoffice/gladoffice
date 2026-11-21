// SPDX-License-Identifier: Apache-2.0
// The PDF editor's toasts are the editors' one shared toast (docs/spec/shell.md, One editor toast).
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import ToastHost from '@gladoffice/ui/svelte/ToastHost.svelte';
import { setPlatform, type OpenedFile } from '@/platform';
import { documentStore } from '@/app/stores/documentStore';
import { fileActions } from '@/app/hooks/fileActions';
import { initI18n } from '@/app/i18n.svelte';
import appSource from '@/app/App.svelte?raw';

beforeAll(() => initI18n());
let host: ReturnType<typeof mount> | undefined;
afterEach(async () => {
  if (host) await unmount(host);
  document.body.replaceChildren();
});

it('PDF toasts go through the shared toast', async () => {
  // the editor mounts the shared host and keeps no toast of its own
  expect(appSource).toContain("import ToastHost from '@gladoffice/ui/svelte/ToastHost.svelte'");
  expect(appSource).toContain('<ToastHost />');
  expect(Object.keys(import.meta.glob('/src/**/Toasts.svelte'))).toEqual([]);
  host = mount(ToastHost, { target: document.body });
  flushSync();
  documentStore.setState({ doc: null, openBytes: vi.fn(async () => {}) });
  setPlatform({ openFiles: vi.fn(), saveAs: vi.fn(), openExternal: vi.fn() });
  const big: OpenedFile = { name: 'big.pdf', bytes: { length: 300 * 2 ** 20 } as Uint8Array };
  await fileActions().openFile(big);
  flushSync();
  const toast = document.querySelector('.app-toast');
  expect(toast).toHaveAttribute('role', 'status');
  expect(toast).toHaveClass('info');
  expect(toast?.textContent).toContain('300 MB');
});
