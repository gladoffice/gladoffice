// SPDX-License-Identifier: Apache-2.0
// Version history's Compare with current in PDF (docs/spec/version-history.md, The dialog):
// the shell's version opens the Compare dialog with that file chosen, no picker.
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import { makeFixture } from '../engine/helpers/fixtures';
import { changeLanguage, initI18n, t } from '@/app/i18n.svelte';
import { setPlatform, type Platform } from '@/platform';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import CompareDialog from '@/app/components/dialogs/CompareDialog.svelte';
import { mountEditor, type PdfEditorHandle } from '@/web/index';
import type { EditorContext } from '@gladoffice/platform';

let handle: PdfEditorHandle | undefined;
let dialog: ReturnType<typeof mount> | undefined;
beforeEach(() => {
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', Observer);
  vi.stubGlobal('IntersectionObserver', Observer);
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(async () => {
  if (dialog) await unmount(dialog);
  dialog = undefined;
  flushSync(() => handle?.dispose());
  handle = undefined;
  uiStore.setState({ dialog: null, busy: null, errorDialog: null });
  document.body.replaceChildren();
  documentStore.getState().close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('PDF opens Compare with the version the shell hands it', async () => {
  const context = {
    platform: {} as EditorContext['platform'],
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    exportFile: vi.fn(async () => true),
  } satisfies EditorContext;
  handle = await mountEditor(document.createElement('div'), context);
  expect(handle.compareExtensions?.()).toEqual(['pdf']);
  const version = await makeFixture('blank');
  handle.compareWith?.({
    id: 'report',
    name: 'Report.pdf',
    bytes: version,
    mimeType: 'application/pdf',
    lastModified: 1,
  });
  const request = uiStore.getState().dialog;
  expect(request).toMatchObject({ kind: 'compare', payload: { file: { name: 'Report.pdf' } } });
  flushSync(() => handle?.dispose());
  handle = undefined;

  // the dialog starts with that file chosen: Compare runs at once, nothing is picked
  await initI18n();
  await changeLanguage('en');
  const openFiles = vi.fn<Platform['openFiles']>();
  setPlatform({ openFiles, saveAs: vi.fn(), openExternal: vi.fn() });
  await documentStore.getState().openBytes({ name: 'text.pdf', bytes: await makeFixture('text') });
  dialog = mount(CompareDialog, {
    target: document.body,
    props: { onClose: vi.fn(), payload: request!.payload },
  });
  flushSync();
  expect(screen.getByRole('button', { name: 'Report.pdf' })).toBeInTheDocument();
  flushSync(() => fireEvent.click(screen.getByTestId('compare-run')));
  await waitFor(() =>
    expect(screen.getByText(t('compare.summary', { changed: 1, total: 1 }))).toBeInTheDocument(),
  );
  expect(openFiles).not.toHaveBeenCalled();
});
