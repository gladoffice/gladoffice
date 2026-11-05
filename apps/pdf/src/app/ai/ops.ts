// SPDX-License-Identifier: Apache-2.0
/**
 * The contract of the PDF agent's operation executors (docs/spec/pdf-agent.md): each
 * operation is a catalog entry with a JSON schema, the permissions it needs and an
 * executor that edits through the user's own command with the run's guard. The
 * surface checks every input against the schema before an executor sees it.
 */
import type { AgentHostPort, AgentToolDef, OfficeFile } from '@gladoffice/platform';
import type { AgentSurfaceRun } from '@gladoffice/platform/agent-surface';
import type { DocumentOpGuard } from '@/app/document/runDocumentOp';
import { PdfAgentFailure, type PdfAgentPermissions } from './page-executor';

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

type Schema = Record<string, unknown>;

/** A tool whose input is an object of `properties`; `optional` names those not required. */
export function opTool(
  name: string,
  description: string,
  properties: Record<string, Schema>,
  optional: string[] = [],
): AgentToolDef {
  return {
    name,
    description,
    inputSchema: {
      type: 'object',
      properties,
      required: Object.keys(properties).filter((key) => !optional.includes(key)),
      additionalProperties: false,
    },
  };
}

export const schema = {
  page: { type: 'integer', minimum: 1, description: 'One-based page number.' },
  pages: (maxItems = 100) => ({
    type: 'array',
    items: { type: 'integer', minimum: 1 },
    minItems: 1,
    maxItems,
    uniqueItems: true,
    description: 'One-based page numbers.',
  }),
  rect: {
    type: 'object',
    description:
      'A rectangle in native PDF points (origin bottom-left, as pdf_pages_list reports).',
    properties: Object.fromEntries(
      ['left', 'bottom', 'right', 'top'].map((key) => [
        key,
        { type: 'number', minimum: -14400, maximum: 14400 },
      ]),
    ),
    required: ['left', 'bottom', 'right', 'top'],
    additionalProperties: false,
  },
  color: {
    type: 'string',
    pattern: '^#[0-9a-fA-F]{6}$',
    description: 'A #rrggbb colour.',
  },
  text: (maxLength = 4096) => ({ type: 'string', minLength: 1, maxLength }),
  attachment: {
    type: 'integer',
    minimum: 0,
    maximum: 63,
    description: "Zero-based index in this Send's attachment list.",
  },
};

/** Check `value` against the subset of JSON Schema the PDF catalog uses. */
function check(value: unknown, rule: Schema, path: string): string | null {
  const at = path || 'the input';
  switch (rule.type) {
    case 'object': {
      if (!value || typeof value !== 'object' || Array.isArray(value))
        return `${at} must be an object`;
      const properties = (rule.properties ?? {}) as Record<string, Schema>;
      const record = value as Record<string, unknown>;
      for (const key of Object.keys(record))
        if (!Object.hasOwn(properties, key)) return `${at} has an unknown property ${key}`;
      for (const key of (rule.required ?? []) as string[])
        if (!Object.hasOwn(record, key)) return `${at} needs ${key}`;
      if (typeof rule.minProperties === 'number' && Object.keys(record).length < rule.minProperties)
        return `${at} needs at least ${rule.minProperties} properties`;
      for (const [key, item] of Object.entries(record)) {
        const problem = check(item, properties[key]!, path ? `${path}.${key}` : key);
        if (problem) return problem;
      }
      return null;
    }
    case 'array': {
      if (!Array.isArray(value)) return `${at} must be a list`;
      if (typeof rule.minItems === 'number' && value.length < rule.minItems)
        return `${at} needs at least ${rule.minItems} items`;
      if (typeof rule.maxItems === 'number' && value.length > rule.maxItems)
        return `${at} takes at most ${rule.maxItems} items`;
      if (
        rule.uniqueItems &&
        new Set(value.map((item) => JSON.stringify(item))).size !== value.length
      )
        return `${at} has repeated items`;
      for (const [index, item] of value.entries()) {
        const problem = check(item, rule.items as Schema, `${at}[${index}]`);
        if (problem) return problem;
      }
      return null;
    }
    case 'string':
      if (typeof value !== 'string') return `${at} must be text`;
      if (typeof rule.minLength === 'number' && value.length < rule.minLength)
        return `${at} is too short`;
      if (typeof rule.maxLength === 'number' && value.length > rule.maxLength)
        return `${at} is too long`;
      if (Array.isArray(rule.enum) && !rule.enum.includes(value))
        return `${at} must be one of ${rule.enum.join(', ')}`;
      if (typeof rule.pattern === 'string' && !new RegExp(rule.pattern).test(value))
        return `${at} has an invalid format`;
      return null;
    case 'boolean':
      return typeof value === 'boolean' ? null : `${at} must be true or false`;
    case 'integer':
    case 'number':
      if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        (rule.type === 'integer' && !Number.isSafeInteger(value))
      )
        return `${at} must be ${rule.type === 'integer' ? 'a whole number' : 'a number'}`;
      if (typeof rule.minimum === 'number' && value < rule.minimum)
        return `${at} must be at least ${rule.minimum}`;
      if (typeof rule.maximum === 'number' && value > rule.maximum)
        return `${at} must be at most ${rule.maximum}`;
      return null;
    default:
      return `${at} has an unsupported schema`;
  }
}

/** The input of `tool` after its schema check; refused with `invalid` otherwise. */
export function checkOpInput(tool: AgentToolDef, input: Record<string, unknown>) {
  const problem = check(input, tool.inputSchema as Schema, '');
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
