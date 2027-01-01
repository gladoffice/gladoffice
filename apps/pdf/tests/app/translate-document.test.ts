// SPDX-License-Identifier: Apache-2.0
// Translate document in the open PDF (docs/spec/translate-document.md, PDFs).
import { PDFDocument, rgb } from 'pdf-lib';
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { encryptFixture } from '../engine/helpers/fixtures';
import { loadFontPackage, serveOwnOrigin } from '../engine/helpers/ownOrigin';
import { call, openAgent, saved, send, textPdf } from './helpers/agent-ops';
import { DocumentChangedError } from '@gladoffice/ai-web/translate-document';
import type { PdfAgentSurface } from '@/app/ai/agent-surface';
import Dialogs from '@/app/components/dialogs/Dialogs.svelte';
import ReviewTab from '@/app/components/ribbon/tabs/ReviewTab.svelte';
import { runDocumentOp, undoDocumentOp } from '@/app/document/runDocumentOp';
import { firstWords, translateOpenPdf } from '@/app/document/translate-document';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { uiStore } from '@/app/stores/uiStore';
import { initI18n } from '@/app/i18n.svelte';
import { PdfDocument } from '@/engine/pdfium/document';
import { rotatePages } from '@/engine/pdfium/pages';
import { isEncrypted } from '@/engine/pdfium/security';
import { extractPageText } from '@/engine/pdfium/text';
import { setPlatform, type OpenedFile, type Platform } from '@/platform';
import { configureFonts } from '@/web/fonts';

let agent: PdfAgentSurface | undefined;
const opened: OpenedFile[] = [];
beforeAll(loadFontPackage, 120_000);
beforeEach(() => {
  serveOwnOrigin();
  configureFonts();
  opened.length = 0;
  setPlatform({ openNew: (file: OpenedFile) => !!opened.push(file) } as unknown as Platform);
});
afterEach(() => {
  agent?.dispose();
  agent = undefined;
  documentStore.getState().close();
  vi.unstubAllGlobals();
});

const open = async (bytes?: Uint8Array) =>
  documentStore.getState().openBytes({ name: 'Report.pdf', bytes: bytes ?? (await textPdf()) });
const pagesOf = (doc: PdfDocument) => [0, 1].map((page) => extractPageText(doc, page).trim());

/** A provider that puts its texts into capitals. */
const shout = async ({ text }: { text: string }) => {
  const list = JSON.parse(text.slice(text.indexOf('['))) as { id: string; text: string }[];
  return JSON.stringify(list.map((each) => ({ ...each, text: each.text.toUpperCase() })));
};
const translate = (replace: boolean, ask = shout) =>
  translateOpenPdf(
    'en',
    { lang: 'fr', terms: '', replace },
    { signal: new AbortController().signal, onProgress() {} },
    undefined,
    ask,
  );

it('the button opens the dialog, and a protected PDF is only copied', async () => {
  await initI18n('en');
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  await open(await encryptFixture(await textPdf(), '', 'owner'));
  const parts = [ReviewTab, Dialogs].map((part) =>
    mount(part, { target: document.body, props: {} }),
  );
  flushSync();
  const button = document.querySelector<HTMLButtonElement>(
    '[data-command="ribbon.review.translateDocument"]',
  )!;
  // the device translates without a provider (docs/spec/translate-offline.md)
  expect(button.closest('.gladoffice-ai')).toBeNull();
  expect(button.disabled).toBe(false);
  button.click();
  await vi.waitFor(
    () => expect(document.querySelector('[data-replace-off="locked"]')).toBeTruthy(),
    20_000,
  );
  expect(document.querySelector('[data-translate-unprotected]')).toBeTruthy();
  for (const part of parts) await unmount(part);
  uiStore.getState().closeDialog();
});

it('a copy opens translated, and the PDF stays', async () => {
  await open(await encryptFixture(await textPdf(), '', 'owner'));
  const { bytes } = documentStore.getState().file!;
  const result = await translate(false);
  expect(result).toMatchObject({ count: 2, failed: [], overflow: [], notRead: [] });
  await result.open!();
  expect(opened[0]!.name).toBe('Report-fr.pdf');
  const copy = await PdfDocument.open(opened[0]!.bytes);
  expect(pagesOf(copy)).toEqual(['PAGE ONE', 'PAGE TWO']);
  expect(isEncrypted(copy)).toBe(false);
  copy.dispose();
  expect(documentStore.getState().file!.bytes).toBe(bytes);
});

it('the device translates a PDF, from the language of its first pages', async () => {
  await open();
  expect(firstWords()).toMatch(/Page one\s+Page two/);
  const device = vi.fn(async (texts: readonly { id: string; text: string }[]) => {
    return new Map(texts.map(({ id, text }) => [id, text.toUpperCase()]));
  });
  const result = await translateOpenPdf(
    'en',
    { lang: 'fr', terms: '', replace: false, translate: device },
    { signal: new AbortController().signal, onProgress() {} },
    undefined,
    () => Promise.reject(new Error('the provider was asked')),
  );
  expect(device).toHaveBeenCalled();
  expect(result).toMatchObject({ count: 2, failed: [] });
});

it('the language of a PDF is that of the words it shows', async () => {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([400, 400]);
  page.drawText('Bonjour tout le monde', { x: 50, y: 300, size: 12 });
  page.drawRectangle({ x: 45, y: 295, width: 200, height: 20, color: rgb(1, 1, 1) });
  page.drawText('Good morning', { x: 50, y: 300, size: 12 });
  await open(await pdf.save());
  expect(firstWords()).toBe('Good morning');
});

it('a paragraph that comes back unchanged is not written', async () => {
  await open();
  const same = async (texts: readonly { id: string; text: string }[]) =>
    new Map(texts.map(({ id, text }) => [id, text === 'Page one' ? text : 'Deux']));
  const run = (translate: typeof same) =>
    translateOpenPdf(
      'en',
      { lang: 'fr', terms: '', replace: false, translate },
      { signal: new AbortController().signal, onProgress() {} },
    );
  expect(await run(same)).toMatchObject({ count: 1, failed: [] });
  const none = await run(async (texts) => new Map(texts.map(({ id, text }) => [id, text])));
  expect(none).toMatchObject({ count: 0, failed: [] });
  expect(none.open).toBeUndefined();
});

it('Replace is one undo step', async () => {
  await open();
  const result = await translate(true);
  expect(result.open).toBeUndefined();
  expect(await saved(pagesOf)).toEqual(['PAGE ONE', 'PAGE TWO']);
  expect(historyStore.getState().past).toHaveLength(1);
  expect(await undoDocumentOp()).toBe(true);
  expect(await saved(pagesOf)).toEqual(['Page one', 'Page two']);
});

it('Cancel while the PDF is replaced shows no error', async () => {
  await open();
  const cancel = new AbortController();
  // as the new bytes are put in the place of the old
  const { replaceBytes } = documentStore.getState();
  documentStore.setState({
    replaceBytes: (...args) => {
      cancel.abort();
      return replaceBytes(...args);
    },
  });
  const { showError } = uiStore.getState();
  const shown = vi.fn();
  uiStore.setState({ showError: shown });
  const choice = { lang: 'fr' as const, terms: '', replace: true };
  const progress = { signal: cancel.signal, onProgress() {} };
  await expect(translateOpenPdf('en', choice, progress, undefined, shout)).rejects.toBeTruthy();
  documentStore.setState({ replaceBytes });
  uiStore.setState({ showError });
  expect(shown).not.toHaveBeenCalled();
  expect(await saved(pagesOf)).toEqual(['Page one', 'Page two']);
});

it('a PDF that changed meanwhile is not replaced', async () => {
  await open();
  const replaced = translate(true, async (request) => {
    await runDocumentOp('rotate: page 1', (doc) => rotatePages(doc, [0], 1));
    return shout(request);
  });
  await expect(replaced).rejects.toBeInstanceOf(DocumentChangedError);
  expect(await saved(pagesOf)).toEqual(['Page one', 'Page two']);
});

it('the assistant reads every text and writes its translation', async () => {
  agent = await openAgent(await textPdf());
  const [read, wrong, wrote] = await send(agent, 'run', [
    call('pdf_texts_read'),
    call('pdf_texts_write', { texts: { nope: 'x' }, lang: 'fr' }),
    call('pdf_texts_write', { texts: { 'p1.1': 'Première page' }, lang: 'fr' }),
  ]);
  expect(read!.ok && JSON.parse(read!.value.output)).toEqual({
    texts: [
      { id: 'p1.1', place: 'text', text: 'Page one' },
      { id: 'p2.1', place: 'text', text: 'Page two' },
    ],
  });
  expect(wrong).toMatchObject({ ok: false, code: 'invalid' });
  expect(!wrong!.ok && wrong!.message).toMatch(/no text has the id nope/);
  expect(wrote).toMatchObject({ ok: true, value: { mutated: true } });
  expect(await saved(pagesOf)).toEqual(['Première page', 'Page two']);
  expect(await agent.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'undone' });
  expect(await saved(pagesOf)).toEqual(['Page one', 'Page two']);
});
