// SPDX-License-Identifier: Apache-2.0
import type { AgentToolDef } from '@gladoffice/platform';
import { redactExactText } from '@/engine/pdfdoc/page-tools-redaction';
import { PdfError } from '@/engine/errors';
import { runBytesOp, type DocumentOpGuard } from '@/app/document/runDocumentOp';
import { useDocumentStore } from '@/app/stores/documentStore';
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
      'Replace only the exact user-captured text selection. Text outside that scope is retained; ambiguous or cross-run selections are rejected.',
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
      'Permanently remove one unique occurrence of exact text on a one-based page from the working PDF. Refuses other pending redactions and signed documents. Never saves or exports.',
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
      'Permanently remove only the exact user-captured text from the working PDF. Refuses ambiguous scopes, other pending redactions and signed documents. Never saves or exports.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

export interface PdfTextOperation {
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

export function preparePdfRedaction(
  input: Record<string, unknown>,
  count: number,
  selection?: { text: string; pages: number[] } | null,
): PdfTextOperation {
  if (Object.keys(input).sort().join(',') !== (selection ? '' : 'find,page'))
    throw new PdfAgentFailure('invalid', 'Supply the exact redaction arguments');
  return preparePdfTextOperation({ ...input, replacement: '' }, count, selection);
}

/** Replace the text in an isolated editing session with the editor's own command. */
async function replaceText(
  bytes: Uint8Array,
  operation: PdfTextOperation,
  password: string | undefined,
  assertCurrent: () => void,
): Promise<Uint8Array> {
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
      run.text.indexOf(operation.find) !== run.text.lastIndexOf(operation.find)
    )
      throw new PdfAgentFailure(
        'unsupported',
        'The text target is missing, ambiguous or spans multiple runs',
      );
    const nextText = run.text.replace(operation.find, operation.replacement);
    if (nextText === run.text) return bytes;
    session.store.dispatch(
      new EditTextCommand({ pageIndex: operation.index, runId: run.id, nextText }),
    );
    if (session.doc.page(operation.index).findRun(run.id)?.text !== nextText)
      throw new PdfAgentFailure('unsupported', 'The text editor could not apply this replacement');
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
  const { password } = useDocumentStore.getState();
  return runBytesOp(
    'editText',
    (bytes) => replaceText(bytes, operation, password, guard.assertCurrent),
    guard,
  );
}

export function executePdfRedaction(
  operation: PdfTextOperation,
  guard: DocumentOpGuard & { assertCurrent(): void },
): Promise<boolean> {
  const { password } = useDocumentStore.getState();
  return runBytesOp(
    'redactApply',
    async (bytes) => {
      try {
        const output = await redactExactText(bytes, operation.index, operation.find, password);
        guard.assertCurrent();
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
