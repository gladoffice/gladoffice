// SPDX-License-Identifier: Apache-2.0
// Opt-in edit sweep over local PDFs (skipped unless CORPUS_DIRS is set; see
// tools/corpus/corpus.mjs for CORPUS_LIMIT, CORPUS_REPORT and CORPUS_PROGRESS). Where
// corpus-roundtrip.test.ts saves a file unedited and with one note, this one runs the
// editor's main edits on each file and checks the reopened result:
// - reorder: the first two pages swap (reorderPages, the Pages panel's path);
// - pages: page 1 turns a quarter, a blank page is added at the end and the last original
//   page is deleted (one save);
// - form: the first text field takes a new value and the first check box flips;
// - text: the first editable run on page 1 with a word of four or more Latin letters gets
//   that word replaced through the text editor's EditTextCommand.
// Each edit starts from the original bytes. Password-protected files are counted apart.
import './helpers/pdfium';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { deletePages, insertBlankPage, rotatePages } from '@/engine/pdfium/pages';
import { allFields, FIELD, setFieldValue } from '@/engine/pdfium/forms';
import { reorderPages } from '@/engine/pdfdoc/reorder';
import { isEncrypted } from '@/engine/pdfium/security';
import { openForEditing, readPage, serialize } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { setFallbackFontSource } from '@/engine/text/config';
import { saveDocument } from '@/app/document/saveDocument';
import {
  CorpusTimeout,
  corpusDirs,
  corpusFiles,
  failureClass,
  noteProgress,
  stackTop,
  tally,
  withTimeout,
  writeReport,
} from '../../../../tools/corpus/corpus.mjs';

/** the comparison squeezes white space: a rewrite may re-flow spaces between runs */
const squeeze = (s: string) => s.replace(/\s+/g, ' ').trim();
/**
 * a turned page's text comes out in its new reading order, its lines split anew: compare
 * its characters (without white space) as a multiset
 */
const glyphs = (s: string) => [...s.replace(/\s+/g, '')].sort().join('');

async function withDoc<T>(bytes: Uint8Array, use: (doc: PdfDocument) => T | Promise<T>) {
  const doc = await PdfDocument.open(bytes);
  try {
    return await use(doc);
  } finally {
    doc.dispose();
  }
}

type Check = 'ok' | 'skipped' | string;

async function reorder(bytes: Uint8Array, texts: string[], encrypted: boolean): Promise<Check> {
  // reordering an encrypted file is a known limit (docs/spec/pdf-page-tools.md)
  if (texts.length < 2 || encrypted) return 'skipped';
  const order = [1, 0, ...texts.slice(2).map((_, i) => i + 2)];
  const saved = await reorderPages(bytes, order);
  return withDoc(saved, (doc) => {
    if (doc.pageCount !== texts.length) return `reorder: pages ${texts.length} → ${doc.pageCount}`;
    if (squeeze(extractPageText(doc, 0)) !== squeeze(texts[1]))
      return 'reorder: page 1 is not the old page 2';
    if (squeeze(extractPageText(doc, 1)) !== squeeze(texts[0]))
      return 'reorder: page 2 is not the old page 1';
    return 'ok';
  });
}

async function pages(bytes: Uint8Array, texts: string[]): Promise<Check> {
  const n = texts.length;
  const saved = await withDoc(bytes, (doc) => {
    const rotation = doc.pageInfo(0).rotation;
    rotatePages(doc, [0], 1);
    insertBlankPage(doc, n, { width: 595, height: 842 });
    if (n >= 2) deletePages(doc, [n - 1]);
    return { bytes: saveDocument(doc), rotation };
  });
  return withDoc(saved.bytes, (doc) => {
    const expected = n >= 2 ? n : n + 1;
    if (doc.pageCount !== expected) return `pages: count ${expected} expected, ${doc.pageCount}`;
    const rotation = doc.pageInfo(0).rotation;
    if (rotation !== (saved.rotation + 1) % 4)
      return `pages: rotation ${saved.rotation} → ${rotation}`;
    if (extractPageText(doc, expected - 1).trim()) return 'pages: the new last page is not blank';
    if (glyphs(extractPageText(doc, 0)) !== glyphs(texts[0])) return 'pages: text of page 1 changed';
    for (let i = 1; i < Math.min(n - 1, 50); i++)
      if (squeeze(extractPageText(doc, i)) !== squeeze(texts[i]))
        return `pages: text of page ${i + 1} changed`;
    return 'ok';
  });
}

async function form(bytes: Uint8Array): Promise<Check> {
  const result = await withDoc(bytes, (doc) => {
    const fields = allFields(doc);
    const text = fields.find((f) => f.field.type === FIELD.TEXTFIELD && !f.field.readOnly);
    const box = fields.find((f) => f.field.type === FIELD.CHECKBOX && !f.field.readOnly);
    if (!text && !box) return null;
    if (text) setFieldValue(doc, text.pageIndex, text.field.index, 'QZXV fill');
    if (box) setFieldValue(doc, box.pageIndex, box.field.index, !box.field.checked);
    return {
      bytes: saveDocument(doc),
      count: fields.length,
      text: text && { page: text.pageIndex, name: text.field.name },
      box: box && { page: box.pageIndex, name: box.field.name, checked: !box.field.checked },
    };
  });
  if (!result) return 'skipped';
  return withDoc(result.bytes, (doc) => {
    const fields = allFields(doc);
    if (fields.length !== result.count) return `form: fields ${result.count} → ${fields.length}`;
    if (result.text) {
      const f = fields.find(
        (x) => x.pageIndex === result.text!.page && x.field.name === result.text!.name,
      );
      if (f?.field.value !== 'QZXV fill') return 'form: the text value was not kept';
    }
    if (result.box) {
      const f = fields.find(
        (x) => x.pageIndex === result.box!.page && x.field.name === result.box!.name,
      );
      if (f?.field.checked !== result.box.checked) return 'form: the check box was not kept';
    }
    return 'ok';
  });
}

async function text(bytes: Uint8Array): Promise<Check> {
  const session = await openForEditing(bytes);
  try {
    const page = readPage(session.store, 0);
    let target: { id: string; word: string; text: string } | undefined;
    for (const run of page.runs) {
      const word = /\b[A-Za-z]{4,}\b/.exec(run.text)?.[0];
      if (word) {
        target = { id: run.id, word, text: run.text };
        break;
      }
    }
    if (!target) return 'skipped';
    const nextText = target.text.replace(target.word, 'Qzxv');
    session.store.dispatch(new EditTextCommand({ pageIndex: 0, runId: target.id, nextText }));
    const saved = await serialize(session.doc);
    return withDoc(saved, (doc) => {
      const after = extractPageText(doc, 0);
      if (!after.includes('Qzxv')) return 'text: the edited word is not in the saved page';
      return 'ok';
    });
  } finally {
    session.pdf.dispose();
  }
}

interface Outcome {
  file: string;
  checks: Record<string, Check>;
}

async function sweep(file: string): Promise<Outcome | 'password'> {
  const bytes = new Uint8Array(readFileSync(file));
  let texts: string[];
  let encrypted: boolean;
  try {
    ({ texts, encrypted } = await withDoc(bytes, (doc) => ({
      texts: Array.from({ length: doc.pageCount }, (_, i) => extractPageText(doc, i)),
      encrypted: isEncrypted(doc),
    })));
  } catch (error) {
    if ((error as { code?: string }).code === 'NEEDS_PASSWORD') return 'password';
    throw error;
  }
  const checks: Record<string, Check> = {};
  const run = async (name: string, check: () => Promise<Check>) => {
    try {
      checks[name] = await check();
    } catch (error) {
      checks[name] = `${name}: threw ${(error as Error).message ?? String(error)} @ ${stackTop(error) ?? ''}`;
    }
  };
  await run('reorder', () => reorder(bytes, texts, encrypted));
  await run('pages', () => pages(bytes, texts));
  await run('form', () => form(bytes));
  await run('text', () => text(bytes));
  return { file, checks };
}

const files = corpusDirs.length ? corpusFiles(/\.pdf$/i) : [];

describe.skipIf(!corpusDirs.length)('pdf corpus edits', () => {
  beforeAll(() => {
    setFallbackFontSource({
      bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')),
    });
  });

  it('pdf corpus edits survive save and reopen', { timeout: 0 }, async () => {
    const outcomes: Outcome[] = [];
    const password: string[] = [];
    const crashes: Array<{ file: string; error: string; at?: string }> = [];
    const hangs: string[] = [];
    for (const file of files) {
      noteProgress(file);
      try {
        const outcome = await withTimeout(sweep(file), 300_000);
        if (outcome === 'password') password.push(file);
        else outcomes.push(outcome);
      } catch (error) {
        if (error instanceof CorpusTimeout) hangs.push(file);
        else
          crashes.push({
            file,
            error: (error as Error).message ?? String(error),
            at: stackTop(error),
          });
      }
    }
    const problems = outcomes.filter((o) =>
      Object.values(o.checks).some((c) => c !== 'ok' && c !== 'skipped'),
    );
    const counts = (name: string) =>
      tally(outcomes.map((o) => (o.checks[name]?.startsWith(`${name}:`) ? 'problem' : o.checks[name])));
    writeReport({
      format: 'pdf-edits',
      files: files.length,
      opened: outcomes.length,
      password: password.length,
      crashes: crashes.length,
      hangs,
      reorder: counts('reorder'),
      pages: counts('pages'),
      form: counts('form'),
      text: counts('text'),
      problemClasses: tally(
        problems.flatMap((o) =>
          Object.values(o.checks)
            .filter((c) => c !== 'ok' && c !== 'skipped')
            .map(failureClass),
        ),
      ),
      crashFiles: crashes,
      problemFiles: problems,
    });
    expect(outcomes.length + password.length + crashes.length + hangs.length).toBe(files.length);
    expect.soft(crashes, 'Files that could not be opened').toEqual([]);
    expect.soft(hangs, 'Files that timed out').toEqual([]);
    expect.soft(problems, 'Files whose edits did not survive save and reopen').toEqual([]);
  });
});
