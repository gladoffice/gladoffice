// SPDX-License-Identifier: Apache-2.0
import type { AgentToolDef } from '@gladoffice/platform';
import { redactExactText } from '@/engine/pdfdoc/page-tools-redaction';
import { PdfError } from '@/engine/errors';
import { runBytesOp, type DocumentOpGuard } from '@/app/document/runDocumentOp';
import { documentStore } from '@/app/stores/documentStore';
import { ensureFontsForText } from '@/engine/fonts/fallback';
import { openForEditing, readPage, serialize } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { PdfAgentFailure } from './page-executor';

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
      'Replace only the exact user-captured text selection. Text outside that scope is retained; ambiguous selections are rejected. A selection of several lines is replaced line by line: give the replacement as the same number of lines separated by \\n, each line replacing its own line and keeping its closing punctuation.',
    inputSchema: {
      type: 'object',
      properties: { replacement: { type: 'string', maxLength: 4096 } },
      required: ['replacement'],
      additionalProperties: false,
    },
  },
];

export const PDF_REDACTION_TOOLS: readonly AgentToolDef[] = [
  {
    name: 'pdf_redact_text',
    description:
      'Permanently remove exact text from a page. One unique occurrence on a one-based page of the working PDF: page and find, or targets (a list of them) to redact several in one step with one confirmation. Refuses while the user has pending redaction marks (apply them with pdf_redactions_apply first) and on signed documents. Never saves or exports.',
    inputSchema: {
      type: 'object',
      properties: {
        page: { type: 'integer', minimum: 1 },
        find: { type: 'string', minLength: 1, maxLength: 4096 },
        targets: {
          type: 'array',
          minItems: 1,
          maxItems: 50,
          items: {
            type: 'object',
            properties: {
              page: { type: 'integer', minimum: 1 },
              find: { type: 'string', minLength: 1, maxLength: 4096 },
            },
            required: ['page', 'find'],
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'pdf_redact_selection',
    description:
      'Permanently remove only the exact user-captured text from the working PDF. Refuses ambiguous scopes, other pending redactions and signed documents. Never saves or exports.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

interface PdfTextOperation {
  index: number;
  find: string;
  replacement: string;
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

/** One redaction, or a batch of `targets` redacted as one history entry. */
export function preparePdfRedaction(
  input: Record<string, unknown>,
  count: number,
  selection?: { text: string; pages: number[] } | null,
): PdfTextOperation[] {
  const keys = Object.keys(input).sort().join(',');
  if (!selection && keys === 'targets' && Array.isArray(input.targets)) {
    if (!input.targets.length || input.targets.length > 50)
      throw new PdfAgentFailure('invalid', 'Supply 1 to 50 redaction targets');
    return (input.targets as unknown[])
      .map((target) =>
        preparePdfRedaction(
          target && typeof target === 'object' ? (target as Record<string, unknown>) : {},
          count,
        ),
      )
      .flat();
  }
  if (keys !== (selection ? '' : 'find,page'))
    throw new PdfAgentFailure('invalid', 'Supply the exact redaction arguments');
  return [preparePdfTextOperation({ ...input, replacement: '' }, count, selection)];
}

/**
 * The find/replacement pairs of an operation: one pair, or one per line when the text
 * spans line breaks (each line lives in its own text run or line of a run).
 */
function linePairs(operation: PdfTextOperation): [string, string][] {
  const finds = operation.find.split(/\r?\n/);
  if (finds.length === 1) return [[operation.find, operation.replacement]];
  const replacements = operation.replacement.split(/\r?\n/);
  if (replacements.length !== finds.length)
    throw new PdfAgentFailure(
      'invalid',
      `The text spans ${finds.length} lines; give the replacement as exactly ${finds.length} lines separated by line breaks, each replacing its own line, with each line's closing punctuation kept at its end.`,
    );
  return finds
    .map((find, line): [string, string] => [find.trim(), replacements[line]!.trim()])
    .filter(([find, replacement]) => find || replacement);
}

/** Replace the text in an isolated editing session with the editor's own command. */
async function replaceText(
  bytes: Uint8Array,
  operation: PdfTextOperation,
  password: string | undefined,
  assertCurrent: () => void,
): Promise<Uint8Array> {
  const pairs = linePairs(operation);
  await ensureFontsForText(operation.replacement);
  assertCurrent();
  const session = await openForEditing(bytes, password);
  try {
    assertCurrent();
    let changed = false;
    for (const [find, replacement] of pairs) {
      if (!find) throw new PdfAgentFailure('invalid', 'Every replaced line needs text to replace');
      const page = readPage(session.store, operation.index);
      const matches = page.runs.filter((run) => !run.locked && run.text.includes(find));
      const run = matches[0];
      if (matches.length !== 1 || !run || run.text.indexOf(find) !== run.text.lastIndexOf(find))
        throw new PdfAgentFailure(
          'unsupported',
          'The text target is missing, ambiguous or spans multiple runs',
        );
      const nextText = run.text.replace(find, replacement);
      if (nextText === run.text) continue;
      session.store.dispatch(
        new EditTextCommand({ pageIndex: operation.index, runId: run.id, nextText }),
      );
      if (session.doc.page(operation.index).findRun(run.id)?.text !== nextText)
        throw new PdfAgentFailure(
          'unsupported',
          'The text editor could not apply this replacement',
        );
      changed = true;
    }
    if (!changed) return bytes;
    const output = await serialize(session.doc);
    assertCurrent();
    return output;
  } finally {
    session.store.clearDocument();
    session.pdf.dispose();
  }
}

export function executePdfTextOperation(
  operation: PdfTextOperation,
  guard: DocumentOpGuard & { assertCurrent(): void },
): Promise<boolean> {
  const { password } = documentStore.getState();
  return runBytesOp(
    'editText',
    (bytes) => replaceText(bytes, operation, password, guard.assertCurrent),
    guard,
  );
}

/** Redacts the operations in order, all in one history entry. */
export function executePdfRedaction(
  operations: PdfTextOperation[],
  guard: DocumentOpGuard & { assertCurrent(): void },
): Promise<boolean> {
  const { password } = documentStore.getState();
  return runBytesOp(
    'redactApply',
    async (bytes) => {
      try {
        let output = bytes;
        for (const operation of operations) {
          output = await redactExactText(output, operation.index, operation.find, password);
          guard.assertCurrent();
        }
        return output;
      } catch (error) {
        // The engine's refusals are application-written messages.
        if (error instanceof PdfError && error.code === 'UNSUPPORTED')
          throw new PdfAgentFailure('unsupported', error.message);
        throw error;
      }
    },
    guard,
  );
}
