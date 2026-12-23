// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/pdf.md, Dialogs: a dialog closes once its work is done; one whose
// operation fails, is refused or is cancelled stays open with what the user entered.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { flushSync, mount, unmount, type Component } from 'svelte';
import '../engine/helpers/pdfium';
import { encryptFixture, makeFixture } from '../engine/helpers/fixtures';
import { changeLanguage, initI18n } from '@/app/i18n.svelte';
import { setPlatform, type Platform } from '@/platform';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { uiStore } from '@/app/stores/uiStore';
import { protectActions } from '@/app/protect/protectActions';
import ApplyRedactionsDialog from '@/app/components/dialogs/ApplyRedactionsDialog.svelte';
import BackgroundDialog from '@/app/components/dialogs/BackgroundDialog.svelte';
import CompressDialog from '@/app/components/dialogs/CompressDialog.svelte';
import CropDialog from '@/app/components/dialogs/CropDialog.svelte';
import DeletePagesDialog from '@/app/components/dialogs/DeletePagesDialog.svelte';
import ExtractPagesDialog from '@/app/components/dialogs/ExtractPagesDialog.svelte';
import LinkDialog from '@/app/components/dialogs/LinkDialog.svelte';
import PropertiesDialog from '@/app/components/dialogs/PropertiesDialog.svelte';
import ProtectDialog from '@/app/components/dialogs/ProtectDialog.svelte';
import RemoveMetadataDialog from '@/app/components/dialogs/RemoveMetadataDialog.svelte';
import RemoveSecurityDialog from '@/app/components/dialogs/RemoveSecurityDialog.svelte';
import ReplacePagesDialog from '@/app/components/dialogs/ReplacePagesDialog.svelte';

type Dialog = Component<{ onClose: () => void; payload?: Record<string, unknown> }>;

let mounted: ReturnType<typeof mount> | undefined;
const saveAs = vi.fn<Platform['saveAs']>();
const openFiles = vi.fn<Platform['openFiles']>();
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  saveAs.mockReset().mockResolvedValue({ ok: true });
  openFiles.mockReset().mockResolvedValue([{ name: 'text.pdf', bytes: await makeFixture('text') }]);
  setPlatform({ saveAs, openFiles, openExternal: vi.fn() });
  uiStore.setState({ errorDialog: null, busy: null });
  await documentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await makeFixture('two-pages') });
  viewStore.setState({ currentPage: 0, selectedPages: [] });
});
afterEach(async () => {
  if (mounted) await unmount(mounted);
  mounted = undefined;
  document.body.replaceChildren();
  documentStore.getState().close();
  vi.restoreAllMocks();
});
function setup(component: Dialog, payload?: Record<string, unknown>) {
  const close = vi.fn();
  mounted = mount(component, { target: document.body, props: { onClose: close, payload } });
  flushSync();
  return close;
}
function click(element: HTMLElement) {
  fireEvent.click(element);
  flushSync();
}
function input(testId: string, value: string) {
  fireEvent.input(screen.getByTestId(testId), { target: { value } });
  flushSync();
}
/** the operation's promise and the dialog's code after it have run */
const settled = () => new Promise((resolve) => setTimeout(resolve));
const primary = () => document.querySelector<HTMLElement>('.gladoffice-dialog-actions')!;
const submit = () => click(primary().querySelector<HTMLElement>('button:last-child')!);

const rect = { left: 10, bottom: 10, right: 100, top: 40 };
const cases: [string, Dialog, (() => void | Promise<void>)?, Record<string, unknown>?][] = [
  ['Link', LinkDialog, () => input('link-url', 'https://example.test/'), { pageIndex: 1, rect }],
  ['Properties', PropertiesDialog, () => input('prop-title', 'Edited')],
  ['Crop', CropDialog, () => input('crop-left', '2')],
  [
    'Replace pages',
    ReplacePagesDialog,
    async () => {
      click(screen.getByRole('button', { name: 'Browse…' }));
      await waitFor(() => expect(screen.getByDisplayValue('text.pdf')).toBeInTheDocument());
    },
  ],
  ['Background', BackgroundDialog],
  ['Extract pages', ExtractPagesDialog],
  ['Delete pages', DeletePagesDialog],
  [
    'Protect',
    ProtectDialog,
    () => {
      input('protect-user', 'secret');
      input('protect-user-confirm', 'secret');
    },
  ],
  ['Remove security', RemoveSecurityDialog],
  ['Compress', CompressDialog],
  ['Remove metadata', RemoveMetadataDialog],
  [
    'Apply redactions',
    ApplyRedactionsDialog,
    undefined,
    // the dialog counts the marked areas as it opens
    { marked: true },
  ],
];
it.each(cases)(
  'PDF %s dialog stays open when its work is refused and closes once it is done',
  async (_name, dialog, fill, payload) => {
    if (payload?.marked) await protectActions.markArea(0, rect);
    const close = setup(dialog, payload);
    await fill?.();
    // another operation owns the document
    uiStore.setState({ busy: 'print' });
    submit();
    await settled();
    expect(close).not.toHaveBeenCalled();
    uiStore.setState({ busy: null });
    submit();
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
  },
);

it.each(cases)(
  'PDF %s dialog closed while its work runs leaves the dialog opened since',
  async (_name, dialog, fill, payload) => {
    if (payload?.marked) await protectActions.markArea(0, rect);
    const close = setup(dialog, payload);
    await fill?.();
    submit();
    expect(uiStore.getState().busy).not.toBeNull();
    // Escape: `close` would now act on whichever dialog is open
    await unmount(mounted!);
    mounted = undefined;
    await waitFor(() => expect(uiStore.getState().busy).toBeNull());
    await settled();
    expect(close).not.toHaveBeenCalled();
  },
);

it('PDF Extract pages dialog stays open when the save is cancelled, and its pages stay', async () => {
  saveAs.mockResolvedValue({ ok: false });
  const close = setup(ExtractPagesDialog, { pages: [1] });
  click(screen.getByRole('checkbox', { name: /Delete the pages/ }));
  submit();
  await waitFor(() => expect(saveAs).toHaveBeenCalledOnce());
  await settled();
  expect(close).not.toHaveBeenCalled();
  expect(documentStore.getState().pages).toHaveLength(2);
});

it('PDF Remove security dialog stays open for another try after a wrong owner password', async () => {
  const bytes = await encryptFixture(await makeFixture('two-pages'), '', 'owner');
  await documentStore.getState().openBytes({ name: 'locked.pdf', bytes });
  const close = setup(RemoveSecurityDialog);
  input('remove-security-password', 'wrong');
  submit();
  await waitFor(() => expect(uiStore.getState().errorDialog).not.toBeNull());
  await settled();
  expect(close).not.toHaveBeenCalled();
  input('remove-security-password', 'owner');
  submit();
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
});
