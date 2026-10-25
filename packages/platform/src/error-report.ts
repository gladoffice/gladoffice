// SPDX-License-Identifier: Apache-2.0
/**
 * The user-driven bug report (docs/spec/quality.md, Bug reports): a plain-text report the
 * user copies and sends themselves. Nothing here makes a request; the report never holds
 * document content.
 */

/** Where a user sends a report. */
export const BUG_REPORT_ISSUES = 'https://github.com/gladoffice/gladoffice/issues'
export const BUG_REPORT_EMAIL = 'contact@gladoffice.com'

const MAX_STACK = 4000

export interface ErrorReport {
  /** the build's version with its commit; empty when unknown (tests, dev) */
  version: string
  userAgent: string
  /** the interface language */
  language?: string
  /** the editor kind; omitted for the shell */
  editor?: string
  message: string
  stack?: string
  time?: Date
  /** the last uncaught error of the page or frame, left out when it is the one reported */
  lastUncaught?: RecordedError | undefined
}

/** An error kept for the next report. */
export interface RecordedError {
  message: string
  stack?: string
  time: Date
}

/** The message and stack of anything thrown: an Error, a string, or a plain object. */
export function errorDetails(error: unknown): { message: string; stack?: string } {
  if (typeof error === 'string') return { message: error }
  if (error && typeof error === 'object') {
    const { message, stack } = error as { message?: unknown; stack?: unknown }
    return {
      message: typeof message === 'string' && message ? message : String(error),
      ...(typeof stack === 'string' && stack ? { stack } : {}),
    }
  }
  return { message: error === undefined || error === null ? 'Unknown error' : String(error) }
}

const cut = (stack: string | undefined) =>
  stack && stack.length > MAX_STACK ? `${stack.slice(0, MAX_STACK)}…` : stack

export function formatErrorReport(report: ErrorReport): string {
  const stack = cut(report.stack)
  const last = report.lastUncaught
  const lastShown =
    last && !(last.message === report.message && (last.stack ?? '') === (report.stack ?? ''))
      ? last
      : undefined
  const lastStack = cut(lastShown?.stack)
  const lines = [
    'GladOffice error report',
    `Version: ${report.version || 'unknown'}`,
    `Browser: ${report.userAgent}`,
    ...(report.language ? [`Language: ${report.language}`] : []),
    `Editor: ${report.editor || 'shell'}`,
    `Time: ${(report.time ?? new Date()).toISOString()}`,
    '',
    `Error: ${report.message}`,
    ...(stack ? ['', 'Stack:', stack] : []),
    ...(lastShown
      ? [
          '',
          `Last uncaught error (${lastShown.time.toISOString()}): ${lastShown.message}`,
          ...(lastStack ? [lastStack] : []),
        ]
      : []),
    '',
    'No document content is included.',
  ]
  return lines.join('\n')
}

interface CopyEnvironment {
  clipboard?: Pick<Clipboard, 'writeText'> | undefined
  document?:
    | {
        createElement(tag: 'textarea'): {
          value: string
          style: object
          setAttribute(name: string, value: string): void
          select(): void
          remove(): void
        }
        body: { append(node: never): void } | null
        execCommand(command: 'copy'): boolean
      }
    | undefined
}

/**
 * Put text on the clipboard: the async clipboard API, else a selected text area (a frame
 * without clipboard permission, an older browser). True when one of them copied.
 */
export async function copyText(
  text: string,
  env: CopyEnvironment = {
    clipboard: globalThis.navigator?.clipboard,
    document: globalThis.document as unknown as CopyEnvironment['document'],
  },
): Promise<boolean> {
  try {
    if (env.clipboard) {
      await env.clipboard.writeText(text)
      return true
    }
  } catch {
    /* Fall back to a selection copy below. */
  }
  const doc = env.document
  if (!doc?.body) return false
  const area = doc.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  Object.assign(area.style, { position: 'fixed', insetBlockStart: '-1000px', opacity: '0' })
  doc.body.append(area as never)
  try {
    area.select()
    return doc.execCommand('copy')
  } catch {
    return false
  } finally {
    area.remove()
  }
}

let lastUncaught: RecordedError | undefined

/** Keep an uncaught error or rejection for the next report; nothing is shown for it. */
export function recordUncaughtError(error: unknown, time = new Date()): void {
  lastUncaught = { ...errorDetails(error), time }
}

export function lastUncaughtError(): RecordedError | undefined {
  return lastUncaught
}

type ErrorTarget = Pick<Window, 'addEventListener' | 'removeEventListener'>

/**
 * The page's or frame's `error` and `unhandledrejection` listener: the last one is kept
 * for the next report (docs/spec/quality.md, Bug reports). Returns the removal.
 */
export function watchUncaughtErrors(target: ErrorTarget): () => void {
  const onError = (event: Event) => {
    const { error, message } = event as ErrorEvent
    recordUncaughtError(error ?? message)
  }
  const onRejection = (event: Event) => recordUncaughtError((event as PromiseRejectionEvent).reason)
  target.addEventListener('error', onError)
  target.addEventListener('unhandledrejection', onRejection)
  return () => {
    target.removeEventListener('error', onError)
    target.removeEventListener('unhandledrejection', onRejection)
  }
}

/** An editor's error, as its Copy error details hands it to the host. */
export interface EditorError {
  message: string
  stack?: string
  /** the editor kind, when the host cannot tell (editors in the shell page) */
  editor?: string
}

let editorErrorHandler: ((error: EditorError) => void) | undefined

/**
 * The host's handler for editors' Copy error details: the shell page's, or an editor
 * frame's, which copies the report and has the shell say so. `undefined` removes it.
 */
export function setEditorErrorHandler(handler: ((error: EditorError) => void) | undefined): void {
  editorErrorHandler = handler
}

/** Whether an editor may offer Copy error details: a host takes the report. */
export const canCopyEditorError = (): boolean => !!editorErrorHandler

/**
 * The one Copy error details action of the editors' own error toasts and status errors
 * (Docs, Sheets, Slides and Design, Music, Code & Text): the host builds the report,
 * copies it and says where to send it.
 */
export function copyEditorError(error: unknown, editor?: string): void {
  editorErrorHandler?.({ ...errorDetails(error), ...(editor ? { editor } : {}) })
}
