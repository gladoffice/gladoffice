// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { flushSync, mount, tick, unmount, type Component } from 'svelte';
import { unzipSync } from 'fflate';
import '../engine/helpers/pdfium';
import { encryptFixture, makeFixture } from '../engine/helpers/fixtures';
import { changeLanguage, initI18n, t } from '@/app/i18n.svelte';
import { setPlatform, type Platform } from '@/platform';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { uiStore } from '@/app/stores/uiStore';
import { pageActions } from '@/app/document/pageActions';
import { readFields, FIELD } from '@/engine/pdfium/forms';
import { protectActions, signStore } from '@/app/protect/protectActions';
import { annotationActions } from '@/app/annotations/annotationActions';
import { undoDocumentOp } from '@/app/document/runDocumentOp';
import { openFile } from '@/app/hooks/fileActions';
import { PdfDocument } from '@/engine/pdfium/document';
import { PdfError } from '@/engine/errors';
import {
  ALL_PERMISSIONS,
  encryptDocument,
  isEncrypted,
  PERMISSION,
} from '@/engine/pdfium/security';
import { readAnnotations, ANNOT } from '@/engine/pdfium/annots';
import { createSelfSignedId, signDocument } from '@/engine/sign';
import AddFilesDialog from '@/app/add-files/AddFilesDialog.svelte';
import CompareDialog from '@/app/components/dialogs/CompareDialog.svelte';
import MeasureDialog from '@/app/components/dialogs/MeasureDialog.svelte';
import BatchDialog from '@/app/components/dialogs/BatchDialog.svelte';
import { EC_DIGITAL_ID } from '../engine/helpers/ec-digital-id';
import Dialogs from '@/app/components/dialogs/Dialogs.svelte';
import SignDialog from '@/app/components/dialogs/SignDialog.svelte';
import PasswordDialog from '@/app/components/dialogs/PasswordDialog.svelte';
import ErrorDialog from '@/app/components/dialogs/ErrorDialog.svelte';
import RemoveMetadataDialog from '@/app/components/dialogs/RemoveMetadataDialog.svelte';

const mounted: ReturnType<typeof mount>[] = [];
const openFiles = vi.fn<Platform['openFiles']>();
const saveAs = vi.fn<Platform['saveAs']>();
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  openFiles.mockReset();
  saveAs.mockReset().mockResolvedValue({ ok: true });
  setPlatform({ openFiles, saveAs, openExternal: vi.fn() });
  uiStore.setState({
    dialog: null,
    passwordPrompt: null,
    errorDialog: null,
    busy: null,
  });
  signStore.getState().setId(null);
  await documentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await makeFixture('two-pages') });
  viewStore.setState({ currentPage: 0, selectedPages: [] });
});
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component);
  document.body.replaceChildren();
  documentStore.getState().close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function setup(component: Component<{ onClose: () => void }>) {
  const close = vi.fn();
  mounted.push(mount(component, { target: document.body, props: { onClose: close } }));
  flushSync();
  return close;
}
function click(element: HTMLElement) {
  flushSync(() => fireEvent.click(element));
}
function input(element: HTMLElement, value: string) {
  flushSync(() => fireEvent.input(element, { target: { value } }));
}
/** picks a value in the shared Select, as the user does: open the list, click the option */
function select(trigger: HTMLElement, value: string) {
  click(trigger);
  const option = trigger
    .closest('.menu-select')!
    .querySelector<HTMLElement>(`[role="option"][data-value="${value}"]`);
  if (!option) throw new Error(`no option ${value}`);
  click(option);
}

it('PDF Add files dialog inserts blank pages and chosen file pages with undo', async () => {
  let close = setup(AddFilesDialog);
  expect(screen.getByTestId('add-files-empty')).toBeInTheDocument();
  expect(screen.getByTestId('add-files-submit')).toBeDisabled();
  click(screen.getByTestId('add-files-blank'));
  input(screen.getByTestId('add-files-blank-count'), '2.4');
  expect(screen.getByTestId('add-files-blank-count')).toHaveValue(2);
  select(screen.getAllByRole('combobox')[0]!, 'letter');
  click(screen.getByTestId('add-files-submit'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  // after page 1, the current page, by default
  expect(documentStore.getState().pages).toHaveLength(4);
  expect(documentStore.getState().pages[1]).toMatchObject({ width: 612, height: 792 });
  expect(await undoDocumentOp()).toBe(true);
  expect(documentStore.getState().pages).toHaveLength(2);

  for (const component of mounted.splice(0)) await unmount(component);
  close = setup(AddFilesDialog);
  openFiles.mockResolvedValue([
    { name: 'more.pdf', bytes: await makeFixture('two-pages') },
    { name: 'notes.zip', bytes: new Uint8Array([1]) },
  ]);
  click(screen.getByTestId('add-files-choose'));
  await waitFor(() => expect(screen.getByText('PDF · 2 pages')).toBeInTheDocument());
  expect(screen.getByTestId('add-files-skipped')).toHaveTextContent('notes.zip');
  input(screen.getByTestId('add-files-range'), '5');
  expect(screen.getByRole('alert')).toHaveTextContent(t('addFiles.rangeOutside', { count: 2 }));
  expect(screen.getByTestId('add-files-submit')).toBeDisabled();
  input(screen.getByTestId('add-files-range'), '2');
  click(screen.getByTestId('add-files-start'));
  click(screen.getByTestId('add-files-submit'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(documentStore.getState().pages).toHaveLength(3);
  expect(documentStore.getState().pages[0]!.width).toBe(842);
  expect(await undoDocumentOp()).toBe(true);
  expect(documentStore.getState().pages).toHaveLength(2);
});

async function noCopyPdf(): Promise<Uint8Array> {
  const doc = await PdfDocument.open(await makeFixture('two-pages'));
  try {
    encryptDocument(doc, {
      userPassword: '',
      ownerPassword: 'owner',
      permissions: ALL_PERMISSIONS & ~PERMISSION.COPY,
    });
    return doc.save();
  } finally {
    doc.dispose();
  }
}

function createFromOpenDocument() {
  const openNew = vi.fn<NonNullable<Platform['openNew']>>().mockReturnValue(true);
  setPlatform({ openFiles, saveAs, openExternal: vi.fn(), openNew });
  const close = vi.fn();
  mounted.push(
    mount(AddFilesDialog, {
      target: document.body,
      props: { onClose: close, payload: { mode: 'create' } },
    }),
  );
  flushSync();
  return { close, openNew };
}

it('PDF Add files Create includes an unsaved comment without rewriting the open document', async () => {
  await annotationActions.create(0, {
    subtype: ANNOT.TEXT,
    contents: 'Keep me',
    rect: { left: 50, bottom: 600, right: 70, top: 620 },
  });
  const write = vi.spyOn(documentStore.getState().doc!, 'rawSave');
  const { close, openNew } = createFromOpenDocument();
  await waitFor(() => expect(screen.getByText('PDF · 2 pages')).toBeInTheDocument());
  expect(write).not.toHaveBeenCalled();
  click(screen.getByTestId('add-files-submit'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  const made = await PdfDocument.open(openNew.mock.calls[0]![0].bytes);
  expect(readAnnotations(made, 0)[0]!.contents).toBe('Keep me');
  made.dispose();
});

it('PDF Add files Create asks for the owner password of an open document that does not allow copying', async () => {
  await documentStore.getState().openBytes({ name: 'locked.pdf', bytes: await noCopyPdf() });
  const before = documentStore.getState().file!.bytes;
  const { close, openNew } = createFromOpenDocument();
  await waitFor(() => expect(screen.getByTestId('add-files-password')).toBeInTheDocument());
  expect(screen.getByText(t('addFiles.passwordNeeded'))).toBeInTheDocument();
  expect(screen.getByTestId('add-files-submit')).toBeDisabled();
  const field = screen.getByTestId('add-files-password');
  flushSync(() => fireEvent.change(field, { target: { value: 'owner' } }));
  await waitFor(() => expect(screen.getByTestId('add-files-submit')).toBeEnabled());
  click(screen.getByTestId('add-files-submit'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(openNew).toHaveBeenCalledOnce();
  expect(documentStore.getState().file!.bytes).toBe(before);
  expect(isEncrypted(documentStore.getState().doc!)).toBe(true);
});

it('PDF Add files Create takes the open document with its own security and password', async () => {
  const bytes = await encryptFixture(await makeFixture('two-pages'), 'reader', 'owner');
  await documentStore.getState().openBytes({ name: 'protected.pdf', bytes }, 'reader');
  const strip = vi.spyOn(PdfDocument.prototype, 'saveWithoutSecurity');
  const { close, openNew } = createFromOpenDocument();
  await waitFor(() => expect(screen.getByText('PDF · 2 pages')).toBeInTheDocument());
  click(screen.getByTestId('add-files-submit'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  const made = openNew.mock.calls[0]![0];
  const doc = await PdfDocument.open(made.bytes);
  try {
    expect(doc.pageCount).toBe(2);
  } finally {
    doc.dispose();
  }
  expect(strip).not.toHaveBeenCalled();
  expect(isEncrypted(documentStore.getState().doc!)).toBe(true);
});

it('PDF compare dialog reports real page differences and switches previews', async () => {
  await documentStore.getState().openBytes({ name: 'text.pdf', bytes: await makeFixture('text') });
  openFiles.mockResolvedValue([{ name: 'blank.pdf', bytes: await makeFixture('blank') }]);
  const close = setup(CompareDialog);
  click(screen.getByRole('button', { name: t('compare.choose') }));
  await waitFor(() => expect(screen.getByTestId('compare-run')).toBeEnabled());
  click(screen.getByTestId('compare-run'));
  await waitFor(() =>
    expect(screen.getByText(t('compare.summary', { changed: 1, total: 1 }))).toBeInTheDocument(),
  );
  select(screen.getByLabelText(t('compare.view')), 'text');
  expect(screen.getByText(/One True Doc/)).toBeInTheDocument();
  select(screen.getByLabelText(t('compare.view')), 'sideBySide');
  expect(screen.getByLabelText(t('compare.before')).tagName).toBe('CANVAS');
  expect(screen.getByLabelText(t('compare.after')).tagName).toBe('CANVAS');
  click(screen.getAllByRole('button', { name: 'Close' }).at(-1)!);
  expect(close).toHaveBeenCalledOnce();
});

it('PDF measure dialog calibrates points and saves an undoable measurement', async () => {
  vi.stubGlobal('PointerEvent', MouseEvent);
  const close = setup(MeasureDialog);
  const canvas = await screen.findByTestId('measure-canvas');
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 595,
    height: 842,
  } as DOMRect);
  const point = (x: number) =>
    flushSync(() => fireEvent.pointerDown(canvas, { clientX: x, clientY: 100 }));
  click(screen.getByRole('button', { name: t('measure.calibrate') }));
  point(100);
  point(200);
  expect(canvas.querySelector('polyline')).toHaveAttribute(
    'stroke',
    'var(--pdf-selection-outline)',
  );
  expect(canvas.querySelector('circle')).toHaveAttribute('fill', 'var(--pdf-selection-outline)');
  expect(canvas.querySelector('circle')).toHaveAttribute('stroke', 'var(--surface)');
  // the known length shows the measuring unit (mm) inside the field
  const known = screen.getByRole('textbox', { name: /Known/ });
  expect(document.getElementById(known.getAttribute('aria-describedby')!)).toHaveTextContent('mm');
  input(known, '50');
  click(screen.getByRole('button', { name: 'Apply' }));
  point(100);
  point(200);
  expect(screen.getByTestId('measure-result')).toHaveTextContent('50 mm');
  click(screen.getByRole('button', { name: t('measure.undoPoint') }));
  expect(screen.getByTestId('measure-save')).toBeDisabled();
  point(200);
  click(screen.getByTestId('measure-save'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(readAnnotations(documentStore.getState().doc!, 0)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ subtype: ANNOT.LINE, contents: expect.stringContaining('50 mm') }),
    ]),
  );
  expect(await undoDocumentOp()).toBe(true);
  expect(readAnnotations(documentStore.getState().doc!, 0)).toHaveLength(0);
});

it('PDF measure dialog Clear points drops every point and saves nothing', async () => {
  vi.stubGlobal('PointerEvent', MouseEvent);
  const close = setup(MeasureDialog);
  const canvas = await screen.findByTestId('measure-canvas');
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 595,
    height: 842,
  } as DOMRect);
  const point = (x: number) =>
    flushSync(() => fireEvent.pointerDown(canvas, { clientX: x, clientY: 100 }));
  const clear = () => screen.getByRole<HTMLButtonElement>('button', { name: t('measure.clear') });
  const save = () => screen.getByTestId<HTMLButtonElement>('measure-save');
  expect(clear().disabled).toBe(true);
  point(100);
  point(200);
  expect(canvas.querySelectorAll('circle')).toHaveLength(2);
  expect(save().disabled).toBe(false);
  click(clear());
  expect(canvas.querySelectorAll('circle')).toHaveLength(0);
  expect(canvas.querySelector('polyline')?.getAttribute('points') ?? '').toBe('');
  expect(save().disabled).toBe(true);
  expect(clear().disabled).toBe(true);
  expect(close).not.toHaveBeenCalled();
  expect(readAnnotations(documentStore.getState().doc!, 0)).toHaveLength(0);
});

it('PDF batch dialog reorders files and exports processed PDFs', async () => {
  openFiles.mockResolvedValue([
    { name: 'first.pdf', bytes: await makeFixture('blank') },
    { name: 'second.pdf', bytes: await makeFixture('two-pages') },
  ]);
  setup(BatchDialog);
  click(screen.getByTestId('batch-choose'));
  await waitFor(() => expect(screen.getByText('1. first.pdf')).toBeInTheDocument());
  click(screen.getByRole('button', { name: `${t('batch.moveUp')} 2` }));
  expect(screen.getByText('1. second.pdf')).toBeInTheDocument();
  click(screen.getByRole('button', { name: `${t('batch.moveDown')} 1` }));
  expect(screen.getByText('1. first.pdf')).toBeInTheDocument();
  expect(screen.getByText('2. second.pdf')).toBeInTheDocument();
  click(screen.getByRole('button', { name: `${t('batch.moveUp')} 2` }));
  expect(screen.getByText('1. second.pdf')).toBeInTheDocument();
  select(screen.getByRole('combobox'), '2');
  click(screen.getByTestId('batch-run'));
  await waitFor(() =>
    expect(screen.getByText(t('batch.result', { count: 2, total: 2 }))).toBeInTheDocument(),
  );
  click(screen.getByTestId('batch-download'));
  await waitFor(() => expect(saveAs).toHaveBeenCalledOnce());
  expect(saveAs.mock.calls[0]![0]).toBe('processed-pdfs.zip');
  const files = unzipSync(saveAs.mock.calls[0]![1]);
  const pdfNames = Object.keys(files).filter((name) => name.endsWith('.pdf'));
  expect(pdfNames).toHaveLength(2);
  const output = await PdfDocument.open(files[pdfNames[0]!]!);
  expect(output.pageCount).toBe(2);
  expect(output.pageInfo(0).rotation).toBe(2);
  output.dispose();
  expect(documentStore.getState().pages[0]!.rotation).toBe(0);
});

it('the sign dialog follows the selected page after reordering', async () => {
  const doc = documentStore.getState().doc!;
  const pageObject = doc.m.EPDFDoc_GetPageObjectNumberByIndex(doc.handle, 0);
  const rect = { left: 100, bottom: 100, right: 300, top: 180 };
  const close = vi.fn();
  mounted.push(
    mount(SignDialog, {
      target: document.body,
      props: { onClose: close, payload: { pageObject, rect } },
    }),
  );
  flushSync();
  expect(await pageActions.reverse()).toBe(true);
  const { id } = await createSelfSignedId({ name: 'Signer', password: 'x', days: 5 });
  flushSync(() => signStore.getState().setId(id));
  click(screen.getByTestId('sign-submit'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce(), { timeout: 10000 });
  expect(readFields(documentStore.getState().doc!, 1)).toContainEqual(
    expect.objectContaining({ type: FIELD.SIGNATURE, rect }),
  );
});

it('PDF sign dialog loads an ID with Enter and certifies the document', async () => {
  const { p12 } = await createSelfSignedId({ name: 'Dialog Signer', password: 'secret', days: 5 });
  openFiles.mockResolvedValue([{ name: 'signer.p12', bytes: p12 }]);
  const close = setup(SignDialog);
  click(screen.getByTestId('sign-pick-id'));
  await waitFor(() => expect(screen.getByTestId('sign-id-password')).toBeEnabled());
  input(screen.getByTestId('sign-id-password'), 'wrong');
  flushSync(() => fireEvent.keyDown(screen.getByTestId('sign-id-password'), { key: 'Enter' }));
  // the dialog's own words, not the library's English
  expect(await screen.findByText(t('dialogs.password.wrong'))).toBeInTheDocument();
  expect(screen.getByTestId('sign-submit')).toBeDisabled();
  input(screen.getByTestId('sign-id-password'), 'secret');
  flushSync(() => fireEvent.keyDown(screen.getByTestId('sign-id-password'), { key: 'Enter' }));
  expect(await screen.findByTestId('sign-id-label')).toHaveTextContent('Dialog Signer');
  input(screen.getByTestId('sign-reason'), 'Approved');
  click(screen.getByTestId('sign-certify'));
  // the allowed changes are the shared Select (docs/spec/shell.md, Selects are our own)
  expect(document.querySelector('select')).toBeNull();
  click(screen.getByRole('combobox', { name: t('dialogs.sign.allowed') }));
  click(screen.getByRole('option', { name: t('dialogs.sign.level3') }));
  click(screen.getByTestId('sign-submit'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce(), { timeout: 10000 });
  expect((await protectActions.verifyDetailed())[0]).toMatchObject({
    intact: true,
    signer: 'Dialog Signer',
    reason: 'Approved',
    docMdp: 3,
  });
  expect(viewStore.getState().leftPanel).toBe('signatures');
  expect(signStore.getState().id).toBeNull();
});

it('"create a new ID" in the sign dialog opens that dialog, and the new ID comes back to the same place', async () => {
  const payload = { pageIndex: 1, rect: { left: 1, bottom: 2, right: 3, top: 4 } };
  mounted.push(mount(Dialogs, { target: document.body }));
  uiStore.getState().openDialog('sign', payload);
  click(await screen.findByTestId('sign-create-id'));
  expect(await screen.findByTestId('create-id-dialog')).toBeInTheDocument();
  expect(screen.queryByTestId('sign-dialog')).toBeNull();
  input(screen.getByTestId('create-id-name'), 'New Signer');
  input(screen.getByTestId('create-id-password'), 'pw');
  input(screen.getByTestId('create-id-confirm'), 'pw');
  click(screen.getByTestId('create-id-submit'));
  expect(await screen.findByTestId('sign-id-label', {}, { timeout: 10000 })).toHaveTextContent(
    'New Signer',
  );
  expect(uiStore.getState().dialog).toEqual({ kind: 'sign', payload });
});

it('the sign dialog says that a key of another kind is not supported', async () => {
  openFiles.mockResolvedValue([{ name: 'other.p12', bytes: new Uint8Array() }]);
  vi.spyOn(protectActions, 'loadId').mockRejectedValue(new PdfError('UNSUPPORTED_KEY', 'x'));
  setup(SignDialog);
  click(screen.getByTestId('sign-pick-id'));
  await waitFor(() => expect(screen.getByTestId('sign-id-password')).toBeEnabled());
  click(screen.getByTestId('sign-load-id'));
  expect(await screen.findByText(t('dialogs.error.unsupportedKey'))).toBeInTheDocument();
});

it('the sign dialog takes a digital ID with an EC key, and forgets one that opens after it closed', async () => {
  openFiles.mockResolvedValue([{ name: 'ec.p12', bytes: EC_DIGITAL_ID }]);
  setup(SignDialog);
  click(screen.getByTestId('sign-pick-id'));
  await waitFor(() => expect(screen.getByTestId('sign-id-password')).toBeEnabled());
  input(screen.getByTestId('sign-id-password'), 'pw');
  click(screen.getByTestId('sign-load-id'));
  expect(await screen.findByTestId('sign-id-label')).toHaveTextContent('ec.p12');
  click(screen.getByText(t('dialogs.sign.change')));
  const loading = vi.spyOn(protectActions, 'loadId');
  input(screen.getByTestId('sign-id-password'), 'pw');
  click(screen.getByTestId('sign-load-id'));
  await unmount(mounted.pop()!);
  await loading.mock.results[0]!.value;
  await tick();
  expect(signStore.getState().id).toBeNull();
  loading.mockRestore();
});

it('the sign dialog forgets the unlocked digital ID when it closes', async () => {
  const { id } = await createSelfSignedId({ name: 'Closing Signer', password: 'x', days: 5 });
  setup(SignDialog);
  flushSync(() => signStore.getState().setId(id));
  expect(screen.getByTestId('sign-id-label')).toHaveTextContent('Closing Signer');
  await unmount(mounted.pop()!);
  expect(signStore.getState().id).toBeNull();
  signStore.getState().setId(id);
  await documentStore
    .getState()
    .openBytes({ name: 'other.pdf', bytes: await makeFixture('blank') });
  expect(signStore.getState().id).toBeNull();
});

it('the sign dialog refuses a document certified with no changes', async () => {
  const { id } = await createSelfSignedId({ name: 'Certifier', password: 'x', days: 5 });
  const certified = await signDocument(await makeFixture('text'), { id, pageIndex: 0, certify: 1 });
  await documentStore.getState().openBytes({ name: 'certified.pdf', bytes: certified });
  signStore.getState().setId(id);
  setup(SignDialog);
  expect(screen.getByText(t('signatures.docMdp.1'))).toBeInTheDocument();
  expect(screen.getByTestId('sign-submit')).toBeDisabled();
});

it('Remove metadata on a signed PDF warns first and removes only when confirmed', async () => {
  const remove = vi.spyOn(protectActions, 'removeMetadata').mockResolvedValue(true);
  const cancelled = setup(RemoveMetadataDialog);
  expect(screen.getByTestId('remove-metadata-dialog')).toHaveTextContent(
    t('dialogs.removeMetadata.signed'),
  );
  click(screen.getByRole('button', { name: t('common.cancel') }));
  expect(cancelled).toHaveBeenCalledOnce();
  expect(remove).not.toHaveBeenCalled();
  for (const component of mounted.splice(0)) await unmount(component);
  const confirmed = setup(RemoveMetadataDialog);
  click(screen.getByTestId('remove-metadata-submit'));
  await waitFor(() => expect(confirmed).toHaveBeenCalledOnce());
  expect(remove).toHaveBeenCalledOnce();
});

it('cancelling the digital ID save creates nothing', async () => {
  saveAs.mockResolvedValue({ ok: false, cancelled: true });
  const id = await protectActions.createId({ name: '张三 Test/1', password: 'x', years: 1 });
  expect(id).toBeNull();
  // the file is named after the person, in any script
  expect(saveAs.mock.lastCall![0]).toBe('张三_Test_1.p12');
  expect(signStore.getState().id).toBeNull();
  expect(uiStore.getState().errorDialog).toBeNull();
});

it('PDF password dialog Cancel stops the open it started', async () => {
  const before = documentStore.getState().doc;
  const doc = await PdfDocument.open(await makeFixture('blank'));
  let finish!: (doc: PdfDocument) => void;
  vi.spyOn(PdfDocument, 'open').mockReturnValueOnce(new Promise((done) => (finish = done)));
  uiStore.setState({
    passwordPrompt: { file: { name: 'locked.pdf', bytes: new Uint8Array([1]) }, wrong: false },
  });
  mounted.push(mount(PasswordDialog, { target: document.body }));
  flushSync();
  input(screen.getByTestId('password-input'), 'secret');
  click(screen.getByTestId('password-submit'));
  click(screen.getByText(t('common.cancel')));
  finish(doc);
  await vi.waitFor(() => expect(doc.isDisposed).toBe(true));
  expect(documentStore.getState()).toMatchObject({ loading: false, file: { name: 'source.pdf' } });
  expect(documentStore.getState().doc === before).toBe(true);
});

it('PDF password dialog retries an encrypted file and error dialog dismisses its message', async () => {
  const file = {
    name: 'locked.pdf',
    bytes: await encryptFixture(await makeFixture('blank'), 'secret', 'owner'),
  };
  await openFile(file);
  mounted.push(mount(PasswordDialog, { target: document.body }));
  flushSync();
  const first = screen.getByTestId('password-input');
  input(first, 'wrong');
  click(screen.getByTestId('password-submit'));
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent(t('dialogs.password.wrong')),
  );
  const retry = screen.getByTestId('password-input');
  expect(retry).not.toBe(first);
  expect(retry).toHaveValue('');
  input(retry, 'secret');
  click(screen.getByTestId('password-submit'));
  await waitFor(() => expect(screen.queryByTestId('password-dialog')).not.toBeInTheDocument());
  expect(documentStore.getState().file!.name).toBe('locked.pdf');
  expect(documentStore.getState().password).toBe('secret');
  await openFile({ name: 'invalid.pdf', bytes: new Uint8Array([1, 2, 3]) });
  mounted.push(mount(ErrorDialog, { target: document.body }));
  flushSync();
  expect(screen.getByTestId('error-dialog')).toHaveTextContent(
    t('dialogs.error.invalidFile', { name: 'invalid.pdf' }),
  );
  click(screen.getByRole('button', { name: 'OK' }));
  expect(screen.queryByTestId('error-dialog')).not.toBeInTheDocument();
  expect(uiStore.getState().errorDialog).toBeNull();
});
