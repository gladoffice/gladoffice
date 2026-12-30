// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/pdf.md, Dialogs: a dialog closes once its work is done; one whose
// operation fails, is refused or is cancelled stays open with what the user entered.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { flushSync, mount, tick, unmount, type Component } from 'svelte';
import '../engine/helpers/pdfium';
import { encryptFixture, makeFixture } from '../engine/helpers/fixtures';
import { changeLanguage, initI18n } from '@/app/i18n.svelte';
import { setPlatform, type Platform } from '@/platform';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { uiStore } from '@/app/stores/uiStore';
import { ALL_PERMISSIONS, PERMISSION } from '@/engine/pdfium/security';
import { protectActions, signStore } from '@/app/protect/protectActions';
import { createSelfSignedId } from '@/engine/sign';
import { ANNOT, createAnnotation } from '@/engine/pdfium/annots';
import { addAttachment } from '@/engine/pdfium/attachments';
import { createField, FIELD } from '@/engine/pdfium/forms';
import { writeMetadata } from '@/engine/pdfium/metadata';
import { searchPage } from '@/engine/pdfium/textsel';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { openAgent, textPdf } from './helpers/agent-ops';
import { recordToasts } from './toasts';
import AddFilesDialog from '@/app/add-files/AddFilesDialog.svelte';
import ApplyRedactionsDialog from '@/app/components/dialogs/ApplyRedactionsDialog.svelte';
import BackgroundDialog from '@/app/components/dialogs/BackgroundDialog.svelte';
import BatesDialog from '@/app/components/dialogs/BatesDialog.svelte';
import CompressDialog from '@/app/components/dialogs/CompressDialog.svelte';
import CreateIdDialog from '@/app/components/dialogs/CreateIdDialog.svelte';
import CropDialog from '@/app/components/dialogs/CropDialog.svelte';
import DeletePagesDialog from '@/app/components/dialogs/DeletePagesDialog.svelte';
import ExtractPagesDialog from '@/app/components/dialogs/ExtractPagesDialog.svelte';
import HeaderFooterDialog from '@/app/components/dialogs/HeaderFooterDialog.svelte';
import LinkDialog from '@/app/components/dialogs/LinkDialog.svelte';
import MeasureDialog from '@/app/components/dialogs/MeasureDialog.svelte';
import PageNumbersDialog from '@/app/components/dialogs/PageNumbersDialog.svelte';
import PropertiesDialog from '@/app/components/dialogs/PropertiesDialog.svelte';
import ProtectDialog from '@/app/components/dialogs/ProtectDialog.svelte';
import RemoveMetadataDialog from '@/app/components/dialogs/RemoveMetadataDialog.svelte';
import RemoveSecurityDialog from '@/app/components/dialogs/RemoveSecurityDialog.svelte';
import ReplacePagesDialog from '@/app/components/dialogs/ReplacePagesDialog.svelte';
import SignDialog from '@/app/components/dialogs/SignDialog.svelte';
import SplitDialog from '@/app/components/dialogs/SplitDialog.svelte';
import WatermarkDialog from '@/app/components/dialogs/WatermarkDialog.svelte';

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
  uiStore.setState({ errorDialog: null, busy: null, dialog: null });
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
  ['Properties', PropertiesDialog, () => input('prop-creator', 'Edited')],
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
  [
    'Measure',
    MeasureDialog,
    async () => {
      const canvas = await screen.findByTestId('measure-canvas');
      const box = { left: 0, top: 0, width: 595, height: 842 } as DOMRect;
      vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(box);
      for (const clientX of [100, 200]) fireEvent.pointerDown(canvas, { clientX, clientY: 100 });
      flushSync();
    },
  ],
  ['Bates', BatesDialog],
  ['Split', SplitDialog],
  [
    'Sign',
    SignDialog,
    async () => {
      const { id } = await createSelfSignedId({ name: 'Signer', password: 'secret' });
      signStore.getState().setId(id, id.subject);
      flushSync();
    },
  ],
  ['Add files', AddFilesDialog, () => click(screen.getByTestId('add-files-blank'))],
  ['Watermark', WatermarkDialog],
  [
    'Header & footer',
    HeaderFooterDialog,
    () => {
      fireEvent.input(document.querySelector('.gladoffice-dialog input')!, {
        target: { value: 'Header' },
      });
      flushSync();
    },
  ],
  ['Page numbers', PageNumbersDialog],
];
// it changes no document, so no other operation refuses it; from Sign, its end opens Sign again
const createId: (typeof cases)[number] = [
  'Create ID',
  CreateIdDialog,
  () => {
    input('create-id-name', 'Signer');
    input('create-id-password', 'secret');
    input('create-id-confirm', 'secret');
  },
  { then: 'sign' },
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

it.each([...cases, createId])(
  'PDF %s dialog closed while its work runs leaves the dialog opened since',
  async (_name, dialog, fill, payload) => {
    if (payload?.marked) await protectActions.markArea(0, rect);
    const close = setup(dialog, payload);
    await fill?.();
    submit();
    // an export takes its source first, still in the task of the press
    await tick();
    expect(uiStore.getState().busy).not.toBeNull();
    // Escape: `close` would now act on whichever dialog is open
    await unmount(mounted!);
    mounted = undefined;
    // making a digital ID's key takes seconds on a loaded machine
    await waitFor(() => expect(uiStore.getState().busy).toBeNull(), { timeout: 15_000 });
    await settled();
    expect(close).not.toHaveBeenCalled();
    expect(uiStore.getState().dialog).toBeNull();
  },
);

it('PDF Apply redactions names what else went and where the redacted text still stands', async () => {
  await openAgent(await textPdf()).then((agent) => agent.dispose());
  await runDocumentOp('metadata', (doc) => {
    writeMetadata(doc, { title: 'Page one of two' });
    addAttachment(doc, 'copy.txt', new TextEncoder().encode('Page one'));
    addAttachment(doc, 'old.pdf', new TextEncoder().encode('%PDF-1.7'));
    const place = { left: 20, bottom: 20, right: 90, top: 40 };
    createField(doc, 1, { type: FIELD.TEXTFIELD, rect: place, name: 'Total', value: 'Page one' });
    createAnnotation(doc, 1, { subtype: ANNOT.TEXT, rect: place, contents: 'See Page one.' });
  });
  const [hit] = searchPage(documentStore.getState().doc!, 0, 'Page one');
  const [box] = hit!.rects;
  await protectActions.markArea(0, {
    left: box!.left - 2,
    bottom: box!.bottom - 2,
    right: box!.right + 2,
    top: box!.top + 2,
  });
  const toasts = recordToasts();
  const close = setup(ApplyRedactionsDialog);
  submit();
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  // an earlier test's toast waits for the host and comes first
  expect(toasts.at(-1)).toMatchObject({
    text: '1 redaction(s) applied. Form fields and comments also removed: "Total", Page 2; The redacted text is still in: Document properties, Attachments; Not searched: old.pdf',
    kind: 'info',
  });
});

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

it('PDF Extract pages dialog offers no removal in a document that forbids changes', async () => {
  const removal = () =>
    screen.getByRole<HTMLInputElement>('checkbox', { name: /Delete the pages/ });
  setup(ExtractPagesDialog);
  expect(removal().disabled).toBe(false);
  await unmount(mounted!);
  const permissions = ALL_PERMISSIONS & ~(PERMISSION.MODIFY | PERMISSION.ASSEMBLE);
  await protectActions.protect({ userPassword: '', ownerPassword: 'owner', permissions });
  const { bytes } = documentStore.getState().file!;
  await documentStore.getState().openBytes({ name: 'locked.pdf', bytes });
  setup(ExtractPagesDialog);
  expect(removal().disabled).toBe(true);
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

it('Create takes the open document as it is, without writing it again', async () => {
  const save = vi.spyOn(documentStore.getState().doc!, 'save');
  setup(AddFilesDialog, { mode: 'create' });
  await waitFor(() => expect(screen.getByText('This document')).toBeInTheDocument());
  expect(save).not.toHaveBeenCalled();
});
