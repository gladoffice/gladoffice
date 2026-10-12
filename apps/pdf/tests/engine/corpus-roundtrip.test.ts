// SPDX-License-Identifier: Apache-2.0
// Opt-in round trip over local PDFs (skipped unless CORPUS_DIRS is set; see
// tools/corpus/corpus.mjs for CORPUS_LIMIT, CORPUS_REPORT and CORPUS_PROGRESS). Each file
// is opened, saved the editor's way (saveDocument: a full rewrite, or an incremental
// update when signed) and reopened, once unedited and once after a note is added to the
// first page. Both must keep the page count, every page's text and annotations (plus the
// note) and every signature that verified before. Password-protected files are counted
// apart: the editor asks for the password first.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { ANNOT, createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import { extractPageText } from '@/engine/pdfium/text';
import { verifySignatures } from '@/engine/sign/verify';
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

/** pages whose text is compared; the page count is always compared */
const TEXT_PAGES = 200;

interface State {
  pages: number;
  text: string[];
  annots: number[];
  intactSignatures: number;
}

function stateOf(doc: PdfDocument, bytes: Uint8Array): State {
  const pages = doc.pageCount;
  const text: string[] = [];
  const annots: number[] = [];
  for (let i = 0; i < pages; i++) {
    if (i < TEXT_PAGES) text.push(extractPageText(doc, i));
    annots.push(readAnnotations(doc, i, true).length);
  }
  let intactSignatures = 0;
  try {
    intactSignatures = verifySignatures(doc, bytes).filter((s) => s.intact).length;
  } catch {
    // unreadable signature data counts as none intact
  }
  return { pages, text, annots, intactSignatures };
}

function compare(before: State, after: State, notePage?: number): string[] {
  const problems: string[] = [];
  if (before.pages !== after.pages) problems.push(`pages ${before.pages} → ${after.pages}`);
  if (before.text.some((t, i) => after.text[i] !== t)) problems.push('page text changed');
  const annots = before.annots.map((n, i) => (i === notePage ? n + 1 : n));
  if (annots.some((n, i) => after.annots[i] !== n)) problems.push('annotations changed');
  if (after.intactSignatures < before.intactSignatures)
    problems.push(`signatures broken (${before.intactSignatures} → ${after.intactSignatures})`);
  return problems;
}

async function reopenState(bytes: Uint8Array): Promise<State> {
  const doc = await PdfDocument.open(bytes);
  try {
    return stateOf(doc, bytes);
  } finally {
    doc.dispose();
  }
}

interface Outcome {
  file: string;
  signed: boolean;
  unchanged: string[];
  edited: string[];
}

async function roundTrip(file: string): Promise<Outcome | 'password'> {
  const bytes = new Uint8Array(readFileSync(file));
  let doc: PdfDocument;
  try {
    doc = await PdfDocument.open(bytes);
  } catch (error) {
    if ((error as { code?: string }).code === 'NEEDS_PASSWORD') return 'password';
    throw error;
  }
  try {
    const before = stateOf(doc, bytes);
    const unchanged = compare(before, await reopenState(saveDocument(doc)));
    createAnnotation(doc, 0, {
      subtype: ANNOT.TEXT,
      rect: { left: 20, bottom: 20, right: 40, top: 40 },
      contents: 'QZXV corpus note',
      author: 'GladOffice',
    });
    const edited = compare(before, await reopenState(saveDocument(doc)), 0);
    return { file, signed: before.intactSignatures > 0, unchanged, edited };
  } finally {
    doc.dispose();
  }
}

const files = corpusDirs.length ? corpusFiles(/\.pdf$/i) : [];

describe.skipIf(!corpusDirs.length)('pdf corpus', () => {
  it('pdf corpus round-trips', { timeout: 0 }, async () => {
    const outcomes: Outcome[] = [];
    const password: string[] = [];
    const crashes: Array<{ file: string; error: string; at?: string }> = [];
    const hangs: string[] = [];
    for (const file of files) {
      noteProgress(file);
      try {
        const outcome = await withTimeout(roundTrip(file), 120_000);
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
    writeReport({
      format: 'pdf',
      files: files.length,
      opened: outcomes.length,
      password: password.length,
      signed: outcomes.filter((o) => o.signed).length,
      unchangedOk: outcomes.filter((o) => !o.unchanged.length).length,
      editedOk: outcomes.filter((o) => !o.edited.length).length,
      crashes: crashes.length,
      hangs,
      crashClasses: tally(crashes.map((c) => failureClass(c.error))),
      unchangedProblems: tally(outcomes.flatMap((o) => o.unchanged.map(failureClass))),
      editedProblems: tally(outcomes.flatMap((o) => o.edited.map(failureClass))),
      crashFiles: crashes,
      problemFiles: outcomes
        .filter((o) => o.unchanged.length || o.edited.length)
        .map((o) => ({ file: o.file, signed: o.signed, unchanged: o.unchanged, edited: o.edited })),
    });
    expect(outcomes.length + password.length + crashes.length + hangs.length).toBe(files.length);
    expect.soft(crashes, 'Files that could not complete the round trip').toEqual([]);
    expect.soft(hangs, 'Files that timed out').toEqual([]);
    expect
      .soft(
        outcomes.filter((o) => o.unchanged.length || o.edited.length),
        'Files with unedited or edited round-trip differences',
      )
      .toEqual([]);
  });
});
