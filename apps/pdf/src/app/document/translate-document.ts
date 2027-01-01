// SPDX-License-Identifier: Apache-2.0
// Review › Translate document… (docs/spec/translate-document.md, PDFs): the PDF as it is now,
// translated as a file, opened as a copy or put in the open one's place as one undo step.
import { askProvider } from '@gladoffice/ai-web/ask-provider';
import {
  DocumentChangedError,
  type TranslateHost,
  type TranslateResult,
} from '@gladoffice/ai-web/translate-document';
import type { Lang } from '@gladoffice/i18n';
import { textsPage } from '@gladoffice/i18n/texts-op';
import { providerTranslator, translateTexts } from '@gladoffice/i18n/translate-texts';
import { aiGenerationNow } from '@gladoffice/platform/ai-mode';
import { currentDocumentBytes } from '@/app/editor/editorSession';
import { documentStore } from '@/app/stores/documentStore';
import { readPdfTexts, type PdfTexts, type WrittenTexts } from '@/engine/translate';
import { getPlatform } from '@/platform';
import { pdfEdits } from './edits';
import { DocumentOpCancelled, runBytesOp, type DocumentOpGuard } from './runDocumentOp';
import { runOperation } from './workerOperation';

export { DocumentChangedError };

type Ask = (request: { system: string; text: string }, signal?: AbortSignal) => Promise<string>;

/** Tells the state of the open PDF from any later one. */
const stateNow = () => `${documentStore.getState().sourceGeneration}:${pdfEdits.rev}`;

async function openPdf() {
  const { file, password } = documentStore.getState();
  const bytes = await currentDocumentBytes();
  return file && bytes && { name: file.name, bytes, password, state: stateNow() };
}

/** The text of the first pages, for the language of the PDF. */
export function firstWords(): string {
  const { doc } = documentStore.getState();
  if (!doc) return '';
  const pages = [0, 1, 2].filter((index) => index < doc.pageCount);
  return readPdfTexts(doc, pages)
    .texts.map(({ text }) => text.replace(/<[^>]*>/g, ''))
    .join(' ')
    .slice(0, 5000);
}

export async function translateOpenPdf(
  lang: Lang,
  choice: Parameters<TranslateHost['run']>[0],
  { signal, onProgress }: Parameters<TranslateHost['run']>[1],
  at = aiGenerationNow(),
  ask: Ask = (request, signal) => askProvider(request, { lang, at, signal }),
): Promise<TranslateResult> {
  const pdf = await openPdf();
  if (!pdf) throw new DocumentChangedError();
  const { bytes, password } = pdf;
  const going = () => signal.throwIfAborted();
  const read = await runOperation('readTexts', bytes, password, [], going, signal);
  const { texts, notRead } = read;
  const done = await translateTexts(texts, {
    lang: choice.lang,
    terms: choice.terms,
    signal,
    onProgress,
    translate: choice.translate ?? providerTranslator(ask),
  });
  // an unchanged text keeps its own font: written again it would only look different
  for (const { id, text } of texts) if (done.texts[id] === text) delete done.texts[id];
  const count = Object.keys(done.texts).length;
  const failed = [...done.failed, ...read.kept];
  const result = { count, failed, notRead: notRead.map((index) => index + 1) };
  if (!count) return result;
  const written = ({ count, overflow, kept }: WrittenTexts) => ({
    ...result,
    count,
    overflow,
    failed: [...failed, ...kept],
  });
  if (choice.replace) {
    // Cancel ends the commit without its error dialog
    const assertCurrent = () => {
      if (signal.aborted) throw new DocumentOpCancelled();
    };
    const guard = { assertCurrent, signal };
    return written(await replaceTexts(done.texts, choice.lang, guard, pdf.state));
  }
  const copy = await runOperation(
    'writeTexts',
    bytes,
    password,
    [done.texts, choice.lang, document.baseURI, true],
    going,
    signal,
  );
  const name = `${pdf.name.replace(/\.pdf$/i, '')}-${choice.lang}.pdf`;
  return {
    ...written(copy),
    open: () => getPlatform().openNew?.({ name, bytes: copy.bytes }),
  };
}

/** Writes `texts` into the open PDF, if it is still in the state `since`. */
export async function replaceTexts(
  texts: Record<string, string>,
  lang: string,
  guard: DocumentOpGuard,
  since?: string,
): Promise<WrittenTexts> {
  let written: WrittenTexts | undefined;
  let problem: unknown;
  const done = await runBytesOp(
    'translate: document',
    async (before, assertCurrent, password) => {
      try {
        if (since !== undefined && since !== stateNow()) throw new DocumentChangedError();
        const args = [texts, lang, document.baseURI, false] as [
          typeof texts,
          string,
          string,
          boolean,
        ];
        const { signal } = guard;
        written = await runOperation('writeTexts', before, password, args, assertCurrent, signal);
        return written.bytes;
      } catch (error) {
        problem = error;
        // the caller tells it, not an error dialog
        throw new DocumentOpCancelled();
      }
    },
    guard,
  );
  if (done && written) return written;
  throw problem && !(problem instanceof DocumentOpCancelled) ? problem : new DocumentChangedError();
}

const read = new WeakMap<Uint8Array, PdfTexts>();
const KEPT = 20;

/** The assistant's read, a part from the text `from` on; the parts of one PDF come from one read. */
export async function readOpenTexts(from: unknown, assertCurrent: () => void) {
  const pdf = await openPdf();
  assertCurrent();
  if (!pdf) return null;
  const { bytes, password } = pdf;
  if (!read.has(bytes))
    read.set(bytes, await runOperation('readTexts', bytes, password, [], assertCurrent));
  const { texts, kept, notRead } = read.get(bytes)!;
  const named = kept.slice(0, KEPT).map(({ page, text }) => ({ page, text: text.slice(0, 80) }));
  return JSON.stringify({
    ...(JSON.parse(textsPage(texts, from)) as object),
    ...(kept.length && !from ? { kept: named, keptCount: kept.length } : {}),
    ...(notRead.length ? { notRead: notRead.map((index) => index + 1) } : {}),
  });
}
