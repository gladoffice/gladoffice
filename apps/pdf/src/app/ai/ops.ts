// SPDX-License-Identifier: Apache-2.0
/**
 * The contract of the PDF agent's operation executors (docs/spec/pdf-agent.md): each
 * operation is a catalog entry with a JSON schema, the permissions it needs and an
 * executor that edits through the user's own command with the run's guard. The
 * surface checks every input against the schema before an executor sees it.
 */
import type { AgentHostPort, AgentToolDef, OfficeFile } from '@gladoffice/platform';
import type { AgentSurfaceRun } from '@gladoffice/platform/agent-surface';
import type { DocumentOpGuard } from '../document/op-refused';
import type { PdfDocument } from '../../engine/pdfium/document';
import type { ImageSource } from '../../engine/pdfium/objects';
import { isOwnerUnlocked, readPermissions } from '../../engine/pdfium/security';
import type { AnnotStyle } from '../annotations/annotation-style';
import { PdfAgentFailure, type PdfAgentPermissions } from './agent-failure';
import { schemaProblem, type Schema } from './op-schema';

/** What the document allows the agent: everything when the owner password unlocked it. */
export function documentPermissions(doc: PdfDocument): PdfAgentPermissions {
  if (isOwnerUnlocked(doc)) return { modify: true, copy: true, annotate: true, fillForms: true };
  const { modify, copy, annotate, fillForms } = readPermissions(doc);
  return { modify, copy, annotate, fillForms };
}

/** The document an op is prepared against, in the app or headless. */
export interface PdfOpTarget {
  doc: PdfDocument;
  pageCount: number;
  /** the annotation tools' style: the Review tab's, or the defaults headless */
  style: AnnotStyle;
  /** the op's picture: a Send attachment in the app, a file headless */
  image?: ImageSource;
  /** the PDF's file name, for header and footer macros */
  fileName?: string;
}

/**
 * An op whose check and edit need no store (docs/spec/pdf-agent.md, Command line and MCP):
 * `prepare` refuses an input with a PdfAgentFailure or returns the edit, which the app runs
 * through the user's own command and the command line on its document.
 */
export interface SharedPdfOp<E> {
  tool: AgentToolDef;
  needs: (keyof PdfAgentPermissions)[];
  /** takes a picture: `attachment` in the app, `file` headless */
  picture?: 'required' | 'optional';
  prepare(input: Record<string, unknown>, target: PdfOpTarget): { edit: E; done: string };
}

export interface PdfOpContext {
  pageCount: number;
  guard: DocumentOpGuard & { assertCurrent(): void };
  /** The captured native text range of a selection run; null otherwise. */
  selection: { pageIndex: number; start: number; count: number } | null;
  signal: AbortSignal;
  /** The bytes of the run's attachment at a zero-based index, refused unless its extension is accepted. */
  attachment(index: number, accept: string[]): Promise<{ name: string; bytes: Uint8Array }>;
  /** Open derived PDFs as new unsaved tabs, all or none. */
  openOutputs(files: { name: string; bytes: Uint8Array }[]): void;
  /**
   * Report a long operation's progress (pages done of a total), once per page; each
   * report keeps the tool call alive (docs/spec/agent-rpc.md, Long calls).
   */
  progress(done: number, total: number): void;
}
/** `applied` is set by edits; reads, new-tab outputs and edits that kept the file leave it out. */
export interface PdfOpResult {
  output: string;
  applied?: boolean;
}
export interface PdfOpDefinition {
  tool: AgentToolDef;
  needs: (keyof PdfAgentPermissions)[];
  /** `output` opens new unsaved tabs and leaves the source unchanged. */
  effect: 'read' | 'source-edit' | 'output';
  /** Reads run attachments: offered only when the host can read them. */
  attachments?: boolean;
  /** Offered only in a run started from a captured text selection. */
  selection?: boolean;
  execute(input: Record<string, unknown>, context: PdfOpContext): Promise<PdfOpResult>;
}

/** The bound of a derived PDF the surface opens, as for N-up output. */
const MAX_OUTPUT_BYTES = 32 * 1024 * 1024;

/** The context of one tool call of `run`. */
export function pdfOpContext(options: {
  run: AgentSurfaceRun<{ pages: number[]; range?: { start: number; count: number } }>;
  guard: PdfOpContext['guard'];
  pageCount: number;
  assertCurrent: () => void;
  readAttachment?: AgentHostPort['readAttachment'];
  openOutput?(file: OfficeFile): void;
}): PdfOpContext {
  const { run, assertCurrent, readAttachment, openOutput } = options;
  const range = run.selection?.range;
  return {
    pageCount: options.pageCount,
    guard: options.guard,
    selection: range ? { pageIndex: run.selection!.pages[0]! - 1, ...range } : null,
    signal: run.signal,
    progress: (done, total) => run.progress({ done, total }),
    async attachment(index, accept) {
      const attachmentId = run.attachmentIds[index];
      if (!attachmentId)
        throw new PdfAgentFailure('invalid', `There is no attachment ${index} in this Send.`);
      if (!readAttachment)
        throw new PdfAgentFailure('unsupported', 'Attachments cannot be read here.');
      const reply = await readAttachment({ runId: run.id, attachmentId, accept });
      assertCurrent();
      if (!reply.ok)
        throw new PdfAgentFailure(
          'invalid',
          reply.code === 'unsupported'
            ? `Attachment ${index} is not a supported file (${accept.join(', ')}).`
            : `Attachment ${index} could not be read.`,
        );
      return reply.value;
    },
    openOutputs(files) {
      assertCurrent();
      if (!openOutput)
        throw new PdfAgentFailure('unsupported', 'This editor cannot open a derived PDF.');
      if (files.some((file) => file.bytes.length > MAX_OUTPUT_BYTES))
        throw new PdfAgentFailure('unsupported', 'The derived PDF is too large to open.');
      for (const file of files)
        openOutput({
          id: crypto.randomUUID(),
          name: file.name,
          bytes: file.bytes.slice(),
          mimeType: 'application/pdf',
          lastModified: Date.now(),
        });
    },
  };
}

export { opTool, schema } from './op-schema';

/** The input of `tool` after its schema check; refused with `invalid` otherwise. */
export function checkOpInput(tool: AgentToolDef, input: Record<string, unknown>) {
  const problem = schemaProblem(input, tool.inputSchema as Schema);
  if (problem) throw new PdfAgentFailure('invalid', `Invalid arguments: ${problem}.`);
  return input;
}

/** Zero-based index of a one-based `page`, refused when it is outside the document. */
export function pageIndex(page: unknown, pageCount: number): number {
  if (!Number.isSafeInteger(page) || (page as number) < 1 || (page as number) > pageCount)
    throw new PdfAgentFailure('invalid', `Page ${String(page)} does not exist.`);
  return (page as number) - 1;
}
export function pageIndices(pages: unknown, pageCount: number): number[] {
  return (pages as unknown[]).map((page) => pageIndex(page, pageCount));
}

export function hexColor(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/** Refuse a rectangle with no area. */
export function validRect<T extends { left: number; bottom: number; right: number; top: number }>(
  rect: T,
): T {
  if (rect.left >= rect.right || rect.bottom >= rect.top)
    throw new PdfAgentFailure('invalid', 'The rectangle needs left < right and bottom < top.');
  return { ...rect };
}

export function edited(applied: boolean, done: string): PdfOpResult {
  return { output: applied ? done : 'The PDF operation was not applied.', applied };
}
