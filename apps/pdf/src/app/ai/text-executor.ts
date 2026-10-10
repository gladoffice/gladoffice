// SPDX-License-Identifier: Apache-2.0
import type { AgentToolDef } from '@gladoffice/platform';
import { PdfDocument } from '@/engine/pdfium/document';
import { withAlloc, readF64 } from '@/engine/pdfium/memory';
import { withTextPage } from '@/engine/pdfium/text';
import { listRedactions } from '@/engine/pdfium/redact';
import {
  prepareRedactionInverse,
  type RedactionInverseSnapshot,
} from '@/engine/pdfdoc/page-tools-redaction-inverse';
import { PdfError } from '@/engine/errors';
import { runBytesOp } from '@/app/document/runDocumentOp';
import { useDocumentStore } from '@/app/stores/documentStore';
import { ensureFontsForText } from '@/engine/fonts/fallback';
import { openForEditing, readPage, serialize } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import type { TextRunSnapshot } from '@/engine/text/types';
import { pageObjectNumbers, PdfAgentFailure, type PdfInverse } from './run-receipts';
import type { PdfPageExecutorOptions } from './page-executor';

export const PDF_TEXT_TOOLS: readonly AgentToolDef[] = [
  {
    name: 'pdf_text_replace',
    description:
      'Replace one unique occurrence of exact text within a single editable text run on a one-based page. Ambiguous or cross-run matches are rejected. Uses the normal PDF text editor commands.',
    inputSchema: {
      type: 'object',
      properties: {
        page: { type: 'integer', minimum: 1 },
        find: { type: 'string', minLength: 1, maxLength: 4096 },
        replacement: { type: 'string', maxLength: 4096 },
      },
      required: ['page', 'find', 'replacement'],
      additionalProperties: false,
    },
  },
  {
    name: 'pdf_replace_selection',
    description:
      'Replace only the exact user-captured text selection. Text outside that scope is retained; ambiguous or cross-run selections are rejected.',
    inputSchema: {
      type: 'object',
      properties: { replacement: { type: 'string', maxLength: 4096 } },
      required: ['replacement'],
      additionalProperties: false,
    },
  },
];

export interface PdfTextOperation {
  index: number;
  find: string;
  replacement: string;
}
export interface PdfTextAnchor {
  text: string;
  fontSize: number;
  fill: TextRunSnapshot['fill'];
  matrix: TextRunSnapshot['matrix'];
}
export interface PdfTextInverse {
  kind: 'text';
  pageObjectNumber: number;
  before: string;
  after: PdfTextAnchor;
}

export function preparePdfTextOperation(
  input: Record<string, unknown>,
  count: number,
  selection?: { text: string; pages: number[] } | null,
): PdfTextOperation {
  const keys = Object.keys(input).sort().join(',');
  if (
    keys !== (selection ? 'replacement' : 'find,page,replacement') ||
    typeof input.replacement !== 'string' ||
    input.replacement.length > 4096
  )
    throw new PdfAgentFailure('invalid', 'Supply the exact bounded text replacement arguments');
  const page = selection ? (selection.pages.length === 1 ? selection.pages[0] : 0) : input.page;
  const find = selection?.text ?? input.find;
  if (
    !Number.isSafeInteger(page) ||
    (page as number) < 1 ||
    (page as number) > count ||
    typeof find !== 'string' ||
    !find ||
    find.length > 4096
  )
    throw new PdfAgentFailure(
      'invalid',
      'The replacement requires one page and bounded captured text',
    );
  return { index: (page as number) - 1, find, replacement: input.replacement };
}

function anchor(run: TextRunSnapshot): PdfTextAnchor {
  return {
    text: run.text,
    fontSize: run.fontSize,
    fill: { ...run.fill },
    matrix: { ...run.matrix },
  };
}
function anchorMatches(run: TextRunSnapshot, expected: PdfTextAnchor): boolean {
  return (
    run.text === expected.text &&
    run.fontSize === expected.fontSize &&
    JSON.stringify(run.fill) === JSON.stringify(expected.fill) &&
    (Object.keys(expected.matrix) as (keyof typeof expected.matrix)[]).every(
      (key) => Math.abs(run.matrix[key] - expected.matrix[key]) < 0.001,
    )
  );
}

/** Apply existing text commands only to an isolated editing session until adoption. */
async function stageText(
  bytes: Uint8Array,
  operation: PdfTextOperation,
  password: string | undefined,
  assertCurrent: () => void,
  expected?: PdfTextAnchor,
): Promise<{ bytes: Uint8Array; before: string; after: string }> {
  await ensureFontsForText(operation.replacement);
  assertCurrent();
  const session = await openForEditing(bytes, password);
  try {
    assertCurrent();
    const page = readPage(session.store, operation.index);
    const matches = page.runs.filter((run) => !run.locked && run.text.includes(operation.find));
    const run = matches[0];
    if (
      matches.length !== 1 ||
      !run ||
      run.text.indexOf(operation.find) !== run.text.lastIndexOf(operation.find) ||
      (expected && !anchorMatches(run, expected))
    )
      throw new PdfAgentFailure(
        expected ? 'conflict' : 'unsupported',
        'The text target is missing, ambiguous, changed or spans multiple runs',
      );
    const nextText = run.text.replace(operation.find, operation.replacement);
    if (nextText === run.text) return { bytes, before: run.text, after: nextText };
    assertCurrent();
    session.store.history.breakCoalescing();
    session.store.dispatch(
      new EditTextCommand({ pageIndex: operation.index, runId: run.id, nextText }),
    );
    const updated = session.doc.page(operation.index).findRun(run.id);
    if (updated?.text !== nextText)
      throw new PdfAgentFailure('unsupported', 'The text editor could not apply this replacement');
    const output = await serialize(session.doc);
    assertCurrent();
    return { bytes: output, before: run.text, after: nextText };
  } finally {
    session.store.clearDocument();
    session.pdf.dispose();
  }
}

async function savedTextAnchor(
  bytes: Uint8Array,
  index: number,
  text: string,
  password: string | undefined,
  assertCurrent: () => void,
): Promise<PdfTextAnchor> {
  const session = await openForEditing(bytes, password);
  try {
    assertCurrent();
    const matches = readPage(session.store, index).runs.filter((run) => run.text === text);
    if (matches.length !== 1)
      throw new PdfAgentFailure(
        'unsupported',
        'The saved replacement has no unique editable identity',
      );
    return anchor(matches[0]!);
  } finally {
    session.store.clearDocument();
    session.pdf.dispose();
  }
}

export async function executePdfTextOperation(
  operation: PdfTextOperation,
  options: PdfPageExecutorOptions,
): Promise<{ applied: boolean; output: string }> {
  const { assertCurrent } = options;
  assertCurrent();
  const captured = useDocumentStore.getState();
  let inverse: PdfInverse | undefined;
  let preparationError: unknown;
  const applied = await runBytesOp(
    'editText',
    async (bytes) => {
      try {
        const numbers = await pageObjectNumbers(bytes, assertCurrent);
        assertCurrent();
        const staged = await stageText(bytes, operation, captured.password, assertCurrent);
        assertCurrent();
        if (staged.bytes === bytes) return bytes;
        const after = await savedTextAnchor(
          staged.bytes,
          operation.index,
          staged.after,
          captured.password,
          assertCurrent,
        );
        assertCurrent();
        const savedNumbers = await pageObjectNumbers(staged.bytes, assertCurrent);
        if (savedNumbers[operation.index] !== numbers[operation.index])
          throw new PdfAgentFailure('unsupported', 'The text editor replaced the page identity');
        inverse = {
          kind: 'text',
          pageObjectNumber: numbers[operation.index]!,
          before: staged.before,
          after,
        };
        return staged.bytes;
      } catch (error) {
        preparationError = error;
        throw error;
      }
    },
    {
      assertCurrent,
      onCommitted: (commit) => {
        if (!inverse) throw new Error('The text inverse was not prepared');
        const stamp = {
          ...options.expected,
          revision: JSON.stringify([
            captured.revision + 1,
            commit.document
              .allPageInfos()
              .map((_, index) => (captured.pageRevisions[index] ?? 0) + 1),
          ]),
        };
        options.onCommitted(commit, inverse, stamp);
      },
    },
  );
  if (preparationError) throw preparationError;
  return {
    applied,
    output: applied ? 'Applied the scoped PDF text replacement.' : 'The PDF text was not changed.',
  };
}

export async function undoPdfText(
  bytes: Uint8Array,
  inverse: PdfTextInverse,
  password: string | undefined,
  assertCurrent: () => void,
): Promise<Uint8Array> {
  const numbers = await pageObjectNumbers(bytes, assertCurrent);
  assertCurrent();
  const index = numbers.indexOf(inverse.pageObjectNumber);
  if (index < 0) throw new PdfAgentFailure('conflict', 'The edited text page was removed');
  const staged = await stageText(
    bytes,
    { index, find: inverse.after.text, replacement: inverse.before },
    password,
    assertCurrent,
    inverse.after,
  );
  assertCurrent();
  return staged.bytes;
}

export const PDF_REDACTION_TOOLS: readonly AgentToolDef[] = [
  {
    name: 'pdf_redact_text',
    description:
      'Permanently remove one unique occurrence of exact text on a one-based page from the working PDF. Refuses other pending redactions and unsupported protected documents. Selective undo preserves unrelated later edits. Never saves or exports.',
    inputSchema: {
      type: 'object',
      properties: {
        page: { type: 'integer', minimum: 1 },
        find: { type: 'string', minLength: 1, maxLength: 4096 },
      },
      required: ['page', 'find'],
      additionalProperties: false,
    },
  },
  {
    name: 'pdf_redact_selection',
    description:
      'Permanently remove only the exact user-captured text from the working PDF. Refuses ambiguous scopes, other pending redactions and unsupported protected documents. Selective undo preserves unrelated later edits. Never saves or exports.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

export function preparePdfRedaction(
  input: Record<string, unknown>,
  count: number,
  selection?: { text: string; pages: number[] } | null,
): PdfTextOperation {
  if (Object.keys(input).sort().join(',') !== (selection ? '' : 'find,page'))
    throw new PdfAgentFailure('invalid', 'Supply the exact redaction arguments');
  return preparePdfTextOperation({ ...input, replacement: '' }, count, selection);
}

export async function executePdfRedaction(
  operation: PdfTextOperation,
  options: PdfPageExecutorOptions,
): Promise<{ applied: boolean; output: string }> {
  const { assertCurrent } = options;
  assertCurrent();
  const captured = useDocumentStore.getState();
  let preparationError: unknown;
  let inverse: RedactionInverseSnapshot | undefined;
  const applied = await runBytesOp(
    'redactApply',
    async (bytes) => {
      const doc = await PdfDocument.open(bytes, captured.password);
      try {
        assertCurrent();
        if (listRedactions(doc).length)
          throw new PdfAgentFailure(
            'conflict',
            'Apply or remove the existing manual redaction marks first',
          );
        const quads = withTextPage(doc, operation.index, (textPage) => {
          const characters: { index: number; start: number; text: string }[] = [];
          let text = '';
          for (let index = 0; index < doc.m.FPDFText_CountChars(textPage); index++) {
            const unicode = doc.m.FPDFText_GetUnicode(textPage, index);
            if (!unicode || unicode > 0x10ffff) continue;
            const character = String.fromCodePoint(unicode);
            characters.push({ index, start: text.length, text: character });
            text += character;
          }
          const start = text.indexOf(operation.find);
          if (start < 0 || start !== text.lastIndexOf(operation.find))
            throw new PdfAgentFailure('conflict', 'The redaction text is missing or ambiguous');
          const end = start + operation.find.length;
          return withAlloc(doc.m, 32, (ptr) =>
            characters
              .filter((character) => character.start >= start && character.start < end)
              .flatMap((character) => {
                if (!character.text.trim()) return [];
                if (
                  !doc.m.FPDFText_GetCharBox(
                    textPage,
                    character.index,
                    ptr,
                    ptr + 8,
                    ptr + 16,
                    ptr + 24,
                  )
                )
                  throw new PdfAgentFailure(
                    'unsupported',
                    'A selected character has no redaction geometry',
                  );
                const rect = {
                  left: readF64(doc.m, ptr),
                  right: readF64(doc.m, ptr + 8),
                  bottom: readF64(doc.m, ptr + 16),
                  top: readF64(doc.m, ptr + 24),
                };
                if (rect.left >= rect.right || rect.bottom >= rect.top)
                  throw new PdfAgentFailure(
                    'unsupported',
                    'The selected character geometry is empty',
                  );
                return [rect];
              }),
          );
        });
        if (!quads.length)
          throw new PdfAgentFailure('invalid', 'There is no visible selected text to redact');
        assertCurrent();
        doc.dispose();
        const output = await prepareRedactionInverse(
          bytes,
          { pageIndex: operation.index, quads, text: operation.find },
          captured.password,
          assertCurrent,
        );
        assertCurrent();
        inverse = output.snapshot;
        return output.bytes;
      } catch (error) {
        preparationError =
          error instanceof PdfError && error.code === 'UNSUPPORTED'
            ? new PdfAgentFailure(
                'unsupported',
                'The selected redaction cannot be safely restored on this document',
              )
            : error;
        throw preparationError;
      } finally {
        doc.dispose();
      }
    },
    {
      assertCurrent,
      onCommitted: (commit) => {
        if (!inverse) throw new Error('Committed redaction has no inverse snapshot');
        const stamp = {
          ...options.expected,
          revision: JSON.stringify([
            captured.revision + 1,
            commit.document
              .allPageInfos()
              .map((_, index) => (captured.pageRevisions[index] ?? 0) + 1),
          ]),
        };
        options.onCommitted(commit, { kind: 'redaction', snapshot: inverse }, stamp);
      },
    },
  );
  if (preparationError) throw preparationError;
  return {
    applied,
    output: applied ? 'Redacted the captured PDF text.' : 'The PDF text was not changed.',
  };
}
