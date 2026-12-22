// SPDX-License-Identifier: Apache-2.0
/**
 * Markdown parses off the page, with limits (docs/spec/quality.md, Malformed files).
 * `marked` is quadratic on emphasis runs and nested lists, and Tiptap's list and table
 * tokenizers are superlinear, so a crafted (or just large) file froze the window for tens
 * of seconds. Every page-side parse goes through here: refused when too large or nested
 * too deeply, run in a worker, stopped when it outruns the time limit.
 */
import type { JSONContent } from '@tiptap/core'
import type { Token } from 'marked'
import { createTimedWorker, WorkerTimeoutError } from '@gladoffice/platform/timed-worker'
import { runMarkupJob, type MarkupRequest } from './markup-jobs'

export const MARKUP_LIMITS = {
  /** characters of Markdown or HTML (bytes of a file) */
  maxChars: 16 * 1024 * 1024,
  /** a parse, in milliseconds */
  timeoutMs: 15_000,
  /** a paste waits less: past this it pastes the text as it is */
  pasteTimeoutMs: 5_000,
  /** columns of indentation before a list marker (about 128 levels of nesting) */
  maxListIndent: 256,
  /** elements of an HTML page the Docs import converts */
  maxHtmlElements: 50_000,
  /** tags open at once in an HTML page's text, estimated before it is parsed */
  maxHtmlDepth: 4_096,
} as const

export type MarkupLimit = 'too-large' | 'too-complex'

/** Input refused by a limit: `too-large` before parsing, `too-complex` before or during. */
export class MarkupLimitError extends Error {
  constructor(
    readonly reason: MarkupLimit,
    message: string,
  ) {
    super(message)
    this.name = 'MarkupLimitError'
  }
}

export const isMarkupLimitError = (error: unknown): error is MarkupLimitError =>
  error instanceof Error && error.name === 'MarkupLimitError'

export function assertMarkupSize(length: number): void {
  if (length > MARKUP_LIMITS.maxChars)
    throw new MarkupLimitError(
      'too-large',
      `The text is ${length} characters long; the limit is ${MARKUP_LIMITS.maxChars}.`,
    )
}

/** List items indented this far are candidates; their width in columns decides. */
const INDENTED_ITEM = /^[ \t]{64,}(?=(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$))/gm

/** Refuses what no parse should start on: too much text, or lists nested too deeply. */
export function assertMarkdownWithinLimits(markdown: string): void {
  assertMarkupSize(markdown.length)
  for (const [indent] of markdown.matchAll(INDENTED_ITEM)) {
    let columns = 0
    for (const char of indent) columns = char === '\t' ? columns + 4 - (columns % 4) : columns + 1
    if (columns >= MARKUP_LIMITS.maxListIndent)
      throw new MarkupLimitError(
        'too-complex',
        `A list item is indented ${columns} columns; the limit is ${MARKUP_LIMITS.maxListIndent}.`,
      )
  }
}

const worker = createTimedWorker<MarkupRequest, JSONContent | Token[] | null>({
  create: () =>
    typeof Worker === 'undefined'
      ? null
      : new Worker(new URL('./markup-worker.ts', import.meta.url), { type: 'module' }),
  inline: runMarkupJob,
})

async function run(
  request: MarkupRequest,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<JSONContent | Token[] | null> {
  assertMarkdownWithinLimits(request.markdown)
  try {
    return await worker.run(request, { timeoutMs, ...(signal ? { signal } : {}) })
  } catch (error) {
    if (error instanceof WorkerTimeoutError)
      throw new MarkupLimitError(
        'too-complex',
        `Reading the Markdown did not finish within ${timeoutMs / 1000} s.`,
      )
    throw error
  }
}

/** Tiptap's parse of `markdown` (what `parseMarkdown` returns), off the page. */
export async function parseMarkdownOffThread(
  markdown: string,
  timeoutMs: number = MARKUP_LIMITS.timeoutMs,
): Promise<JSONContent> {
  const parsed = (await run({ op: 'tiptap', markdown }, timeoutMs)) as JSONContent | null
  if (parsed) return parsed
  // no Markdown block: Tiptap reads the text as HTML, on the page that has a DOM
  const { withEditor } = await import('./editor')
  return withEditor(markdown, 'html', (editor) => editor.getJSON())
}

export interface LexOptions {
  /** the preview's `$…$` / `$$…$$` tokenizers */
  math?: boolean
  gfm?: boolean
  breaks?: boolean
  timeoutMs?: number
  /** aborted, the lex is stopped and rejects: a queued one's time limit runs while it waits */
  signal?: AbortSignal
}

/**
 * `marked`'s tokens for `markdown`, lexed off the page by a fresh `Marked` instance; the
 * page renders them with `new Marked(…).parser(tokens)` and its own renderers, which gives
 * what `parse` gave.
 */
export function lexMarkdownOffThread(markdown: string, options: LexOptions = {}): Promise<Token[]> {
  const { timeoutMs = MARKUP_LIMITS.timeoutMs, signal, ...rest } = options
  return run({ op: 'lex', markdown, ...rest }, timeoutMs, signal) as Promise<Token[]>
}

/** Elements that never hold content, or that the HTML parser closes by itself. */
const NOT_NESTING = new Set(
  (
    'area base br col embed hr img input link meta source track wbr ' +
    'p li dt dd tr td th thead tbody tfoot option optgroup rb rt rp colgroup caption html head body'
  ).split(' '),
)
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)[^>]*>/g

/**
 * Refuses an HTML page whose tags nest deeper than `maxHtmlDepth`, judged from its text
 * before any parse. Browsers flatten a tree past 512 levels, but jsdom (the CLI, tests)
 * has no such cap and stalls on it; unclosed tags count, so the limit is generous.
 */
export function assertHtmlNesting(html: string): void {
  let depth = 0
  for (const [tag, closing, name] of html.matchAll(TAG)) {
    if (NOT_NESTING.has(name!.toLowerCase()) || tag.endsWith('/>')) continue
    depth = closing ? Math.max(0, depth - 1) : depth + 1
    if (depth > MARKUP_LIMITS.maxHtmlDepth)
      throw new MarkupLimitError(
        'too-complex',
        `The HTML nests more than ${MARKUP_LIMITS.maxHtmlDepth} tags deep.`,
      )
  }
}
