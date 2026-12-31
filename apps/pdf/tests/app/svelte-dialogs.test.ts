// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { flushSync, mount, unmount, type Component } from 'svelte';
import { unzipSync } from 'fflate';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { changeLanguage, initI18n, t } from '@/app/i18n.svelte';
import { setPlatform, type Platform } from '@/platform';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { uiStore } from '@/app/stores/uiStore';
import { redoDocumentOp, runDocumentOp, undoDocumentOp } from '@/app/document/runDocumentOp';
import { PdfDocument } from '@/engine/pdfium/document';
import { readMetadata, writeMetadata } from '@/engine/pdfium/metadata';
import { readPdfInfo } from '@/engine/pdfium/info';
import { ALL_PERMISSIONS, encryptDocument, PERMISSION } from '@/engine/pdfium/security';
import { extractPageText } from '@/engine/pdfium/text';
import { readLinks } from '@/engine/pdfium/links';
import { readDecorationGroups } from '@/engine/pdfium/decoration-groups';
import DeletePagesDialog from '@/app/components/dialogs/DeletePagesDialog.svelte';
import ExtractPagesDialog from '@/app/components/dialogs/ExtractPagesDialog.svelte';
import SplitDialog from '@/app/components/dialogs/SplitDialog.svelte';
import CropDialog from '@/app/components/dialogs/CropDialog.svelte';
import PropertiesDialog from '@/app/components/dialogs/PropertiesDialog.svelte';
import LinkDialog from '@/app/components/dialogs/LinkDialog.svelte';
import WatermarkDialog from '@/app/components/dialogs/WatermarkDialog.svelte';
import HeaderFooterDialog from '@/app/components/dialogs/HeaderFooterDialog.svelte';
import ExtractTextDialog from '@/app/components/dialogs/ExtractTextDialog.svelte';
import ToImagesDialog from '@/app/components/dialogs/ToImagesDialog.svelte';
import ReplacePagesDialog from '@/app/components/dialogs/ReplacePagesDialog.svelte';
import OcrDialog from '@/app/components/dialogs/OcrDialog.svelte';
import { OCR_LANGUAGE_KEY } from '@gladoffice/i18n/ocr-languages';

const app = vi.hoisted(() => ({ desktop: false }));
vi.mock('@gladoffice/heavy-files/in-app', () => ({ filesInApp: () => app.desktop }));

const mounted: ReturnType<typeof mount>[] = [];
const saveAs = vi.fn<Platform['saveAs']>();
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  saveAs.mockReset().mockResolvedValue({ ok: true });
  setPlatform({ saveAs, openFiles: vi.fn(), openExternal: vi.fn() });
  uiStore.setState({ errorDialog: null, busy: null });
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
});
function setup(
  component: Component<{ onClose: () => void; payload?: Record<string, unknown> }>,
  payload?: Record<string, unknown>,
) {
  const onClose = vi.fn();
  mounted.push(mount(component, { target: document.body, props: { onClose, payload } }));
  flushSync();
  return onClose;
}
function click(element: HTMLElement) {
  fireEvent.click(element);
  flushSync();
}
function input(element: HTMLElement, value: string) {
  fireEvent.input(element, { target: { value } });
  flushSync();
}
/** picks a value in the shared Select, as the user does: open the list, click the option */
function select(trigger: HTMLElement, value: string) {
  trigger.click();
  flushSync();
  const option = trigger
    .closest('.menu-select')!
    .querySelector<HTMLElement>(`[role="option"][data-value="${value}"]`);
  if (!option) throw new Error(`no option ${value}`);
  option.click();
  flushSync();
}

it('PDF delete dialog validates ranges, follows current pages and deletes with undo', async () => {
  const close = setup(DeletePagesDialog);
  click(screen.getByRole('radio', { name: 'All (2)' }));
  expect(screen.getByTestId('delete-submit')).toBeDisabled();
  click(screen.getByRole('radio', { name: 'Range' }));
  input(screen.getByTestId('scope-range'), '3');
  expect(screen.getByTestId('delete-submit')).toBeDisabled();
  click(screen.getByRole('radio', { name: 'Current page' }));
  flushSync(() => viewStore.getState().goToPage(1));
  click(screen.getByTestId('delete-submit'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(documentStore.getState().pages).toHaveLength(1);
  expect(documentStore.getState().pages[0]!.width).toBe(595);
  expect(await undoDocumentOp()).toBe(true);
  expect(documentStore.getState().pages).toHaveLength(2);
});
it('PDF extract dialog exports its preset selection and removes it only after delivery', async () => {
  const close = setup(ExtractPagesDialog, { pages: [1] });
  click(screen.getByRole('checkbox', { name: /Delete the pages/ }));
  click(screen.getByRole('button', { name: 'Extract…' }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  const output = await PdfDocument.open(saveAs.mock.calls[0]![1]);
  expect(output.pageCount).toBe(1);
  expect(output.pageInfo(0).width).toBe(842);
  output.dispose();
  expect(documentStore.getState().pages).toHaveLength(1);
});
it('PDF split dialog validates ranges and exports the chosen groups', async () => {
  const close = setup(SplitDialog);
  click(screen.getByRole('radio', { name: /Custom ranges/ }));
  const ranges = screen.getByPlaceholderText('1-3; 4-6; 7-');
  input(ranges, '3');
  expect(screen.getByRole('button', { name: 'Split…' })).toBeDisabled();
  input(ranges, '2;1');
  click(screen.getByRole('button', { name: 'Split…' }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(Object.keys(unzipSync(saveAs.mock.calls[0]![1]))).toEqual([
    'source-2-2.pdf',
    'source-1-1.pdf',
  ]);
});
it('PDF crop dialog applies numeric margins in the selected unit', async () => {
  const close = setup(CropDialog);
  select(screen.getByRole('combobox'), 'pt');
  input(screen.getByTestId('crop-left'), '12');
  input(screen.getByTestId('crop-top'), '24');
  click(screen.getByTestId('crop-submit'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(documentStore.getState().pages[0]).toMatchObject({ width: 583, height: 818 });
  expect(documentStore.getState().pages[1]).toMatchObject({ width: 842, height: 595 });
});
it('PDF properties dialog edits authors and the language and leaves the rest as it was', async () => {
  const doc = () => documentStore.getState().doc!;
  await runDocumentOp('info', (d) =>
    writeMetadata(d, { title: ' ', author: 'Ann; Bo', keywords: 'a, b' }),
  );
  const close = setup(PropertiesDialog);
  const field = (id: string) => document.querySelector<HTMLInputElement>(`[data-field="${id}"]`)!;
  expect(document.querySelector('[data-author-role], [data-field="license"]')).toBeNull();
  const names = document.querySelectorAll<HTMLInputElement>('[data-author-name]');
  expect([...names].map((n) => n.value)).toEqual(['Ann', 'Bo']);
  input(names[1]!, 'Cy');
  input(field('language'), 'de, fr');
  click(screen.getByTestId('prop-submit'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(readPdfInfo(doc())).toMatchObject({
    authors: [{ name: 'Ann' }, { name: 'Cy' }],
    language: ['de'],
  });
  expect(readMetadata(doc())).toMatchObject({ title: ' ', keywords: 'a, b' });
});
it('PDF properties dialog writes edited metadata and supports undo', async () => {
  const { modDate } = readMetadata(documentStore.getState().doc!);
  const close = setup(PropertiesDialog);
  input(document.querySelector('[data-field="title"]')!, 'Edited title');
  click(screen.getByTestId('prop-submit'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(readMetadata(documentStore.getState().doc!).title).toBe('Edited title');
  // no saved times (docs/format/README.md, Common metadata): OK leaves ModDate as it was
  expect(readMetadata(documentStore.getState().doc!).modDate).toBe(modDate);
  const savedTitle = async () => {
    const saved = await PdfDocument.open(documentStore.getState().file!.bytes);
    try {
      return readMetadata(saved).title;
    } finally {
      saved.dispose();
    }
  };
  expect(await savedTitle()).toBe('Edited title');
  expect(await undoDocumentOp()).toBe(true);
  expect(readMetadata(documentStore.getState().doc!).title).not.toBe('Edited title');
  expect(await savedTitle()).not.toBe('Edited title');
  expect(await redoDocumentOp()).toBe(true);
  expect(await savedTitle()).toBe('Edited title');
});
it('PDF replace pages dialog swaps the current page for the picked file in the saved PDF and undoes', async () => {
  const openFiles = vi.fn<Platform['openFiles']>();
  openFiles.mockResolvedValue([{ name: 'text.pdf', bytes: await makeFixture('text') }]);
  setPlatform({ saveAs, openFiles, openExternal: vi.fn() });
  const close = setup(ReplacePagesDialog);
  const submit = screen.getByRole('button', { name: 'Replace' });
  expect(submit).toBeDisabled();
  click(screen.getByRole('button', { name: 'Browse…' }));
  await waitFor(() => expect(screen.getByDisplayValue('text.pdf')).toBeInTheDocument());
  expect(submit).toBeEnabled();
  click(submit);
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  const savedPages = async () => {
    const saved = await PdfDocument.open(documentStore.getState().file!.bytes);
    try {
      return Array.from({ length: saved.pageCount }, (_, page) => ({
        width: Math.round(saved.pageInfo(page).width),
        text: extractPageText(saved, page),
      }));
    } finally {
      saved.dispose();
    }
  };
  const replaced = await savedPages();
  expect(replaced.map((page) => page.width)).toEqual([595, 842]);
  expect(replaced[0]!.text).toContain('Hello One True Doc');
  expect(documentStore.getState().pages).toHaveLength(2);
  expect(await undoDocumentOp()).toBe(true);
  const restored = await savedPages();
  expect(restored.map((page) => page.width)).toEqual([595, 842]);
  expect(restored[0]!.text).not.toContain('Hello');
});
it('PDF replace pages dialog refuses a source that does not allow copying', async () => {
  const locked = await PdfDocument.open(await makeFixture('text'));
  encryptDocument(locked, {
    userPassword: '',
    ownerPassword: 'owner',
    permissions: ALL_PERMISSIONS & ~PERMISSION.COPY,
  });
  const bytes = locked.save();
  locked.dispose();
  const before = documentStore.getState().file!.bytes;
  setPlatform({
    saveAs,
    openFiles: vi.fn<Platform['openFiles']>().mockResolvedValue([{ name: 'locked.pdf', bytes }]),
    openExternal: vi.fn(),
  });
  setup(ReplacePagesDialog);
  click(screen.getByRole('button', { name: 'Browse…' }));
  await waitFor(() => expect(screen.getByDisplayValue('locked.pdf')).toBeInTheDocument());
  click(screen.getByRole('button', { name: 'Replace' }));
  await waitFor(() => expect(uiStore.getState().errorDialog).not.toBeNull());
  expect(uiStore.getState().errorDialog!.message).toBe(t('dialogs.error.copyNotAllowed'));
  expect(documentStore.getState().file!.bytes).toBe(before);
});
it('PDF link dialog validates its URL and writes the chosen link rectangle', async () => {
  const rect = { left: 10, bottom: 10, right: 100, top: 40 };
  const close = setup(LinkDialog, { pageIndex: 1, rect });
  click(screen.getByRole('radio', { name: 'Go to a page in this document' }));
  click(screen.getByRole('radio', { name: 'Open a web address' }));
  expect(screen.getByTestId('link-url')).toHaveFocus();
  input(screen.getByTestId('link-url'), 'invalid');
  expect(screen.getByTestId('link-submit')).toBeDisabled();
  input(screen.getByTestId('link-url'), 'https://example.test/');
  click(screen.getByTestId('link-submit'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(readLinks(documentStore.getState().doc!, 1)[0]).toMatchObject({
    rect,
    uri: 'https://example.test/',
  });
});
it.each([
  ['watermark', WatermarkDialog, 'watermark-text'],
  ['header-footer', HeaderFooterDialog, 'Header left'],
] as const)(
  'PDF %s dialog writes edited text to all pages and supports undo',
  async (kind, component, field) => {
    const close = setup(component);
    input(
      kind === 'watermark' ? screen.getByTestId(field) : screen.getByLabelText(field),
      'Dialog text',
    );
    click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    const source = documentStore.getState().doc!;
    expect(readDecorationGroups(source)[0]).toMatchObject({ kind, pages: [0, 1] });
    const saved = await PdfDocument.open(source.save());
    expect(extractPageText(saved, 1)).toContain('Dialog text');
    saved.dispose();
    expect(await undoDocumentOp()).toBe(true);
    expect(readDecorationGroups(documentStore.getState().doc!)).toHaveLength(0);
  },
);
it('PDF extract text dialog displays and saves real document text', async () => {
  await documentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await makeFixture('text') });
  setup(ExtractTextDialog);
  click(screen.getByTestId('extract-text-submit'));
  await waitFor(() =>
    expect((screen.getByTestId('extract-text-output') as HTMLTextAreaElement).value).toContain(
      'Hello',
    ),
  );
  click(screen.getByRole('button', { name: /Save/ }));
  await waitFor(() => expect(saveAs).toHaveBeenCalledOnce());
  expect(new TextDecoder().decode(saveAs.mock.calls[0]![1])).toContain('Hello');
});
it('PDF image dialog exports the chosen page at the selected resolution', async () => {
  setup(ToImagesDialog);
  click(screen.getByRole('radio', { name: 'Current page' }));
  select(screen.getByRole('combobox'), '72');
  click(screen.getByTestId('to-images-submit'));
  await waitFor(() => expect(saveAs).toHaveBeenCalledOnce());
  const [name, png] = saveAs.mock.calls[0]!;
  expect(name).toBe('source-1.png');
  const size = new DataView(png.buffer, png.byteOffset, png.byteLength);
  expect([size.getUint32(16), size.getUint32(20)]).toEqual([595, 842]);
});

it('PDF OCR dialog starts in the remembered language, else the UI language, and remembers a choice', async () => {
  localStorage.removeItem(OCR_LANGUAGE_KEY);
  await changeLanguage('de');
  setup(OcrDialog);
  const language = () => screen.getByTestId('ocr-language') as HTMLButtonElement;
  // first use: the UI language's tessdata
  expect(language().value).toBe('deu');
  select(language(), 'jpn');
  expect(localStorage.getItem(OCR_LANGUAGE_KEY)).toBe('jpn');
  for (const component of mounted.splice(0)) await unmount(component);
  document.body.replaceChildren();
  // a choice made in either OCR dialog is the next one's default
  setup(OcrDialog);
  expect(language().value).toBe('jpn');
  localStorage.removeItem(OCR_LANGUAGE_KEY);
});

it('PDF OCR dialog names the language download in a browser, never in the desktop app', async () => {
  const hint = 'Language data is downloaded the first time it is used.';
  // English downloads on first use like every other language
  for (const code of ['eng', 'jpn']) {
    localStorage.setItem(OCR_LANGUAGE_KEY, code);
    setup(OcrDialog);
    expect(document.body.textContent).toContain(hint);
    for (const component of mounted.splice(0)) await unmount(component);
    document.body.replaceChildren();
  }
  app.desktop = true;
  setup(OcrDialog);
  expect(document.body.textContent).not.toContain(hint);
  app.desktop = false;
  localStorage.removeItem(OCR_LANGUAGE_KEY);
});
