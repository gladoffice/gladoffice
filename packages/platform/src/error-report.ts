// SPDX-License-Identifier: Apache-2.0
/**
 * The user-driven bug report (docs/spec/quality.md, Bug reports): a prefilled GitHub
 * new-issue page and the same report as plain text on the clipboard; the user sends it
 * themselves. Nothing here makes a request; the report never holds document content or
 * file names.
 */
import type { PlatformErrorCode } from './errors'

/** Where a user sends a report. */
export const BUG_REPORT_ISSUES = 'https://github.com/gladoffice/gladoffice/issues'
export const BUG_REPORT_EMAIL = 'contact@gladoffice.com'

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
  /** the open files' names to leave out; those of `setReportFileNames` when absent */
  fileNames?: string[]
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

let knownFileNames: () => string[] = () => []

/**
 * The names of the files this page or frame has open, left out of every report: the
 * shell registers its tabs' names, an editor frame its own file's. `undefined` removes it.
 */
export function setReportFileNames(names: (() => string[]) | undefined): void {
  knownFileNames = names ?? (() => [])
}

export const reportFileNames = (): string[] => knownFileNames()

let reportPage: typeof import('./report-page') | undefined

/**
 * Fetches the report's text (report-page.ts), which the shell and each editor frame do after
 * their first paint: a click then opens the issue page offline and after a new deploy too.
 */
export async function loadReportPage(): Promise<typeof reportPage> {
  try {
    reportPage = await import('./report-page')
  } catch {
    /* tried again at the click */
  }
  return reportPage
}

/**
 * Report on GitHub's click: opens the prefilled issue page and copies the same report. Without
 * the report's text, the issue list opens and nothing is copied.
 */
export async function openErrorReport(
  report: ErrorReport,
): Promise<{ url: string; copied: boolean }> {
  // no await once loaded: popup blockers let through only what the click itself opens
  const page = reportPage ?? (await loadReportPage())
  const url = page ? page.issueUrl(report) : BUG_REPORT_ISSUES
  window.open(url, '_blank', 'noopener,noreferrer')
  return { url, copied: !!page && (await copyText(page.formatErrorReport(report))) }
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

/** An editor's error, as its Report on GitHub hands it to the host. */
export interface EditorError {
  message: string
  stack?: string
  /** the editor kind, when the host cannot tell (editors in the shell page) */
  editor?: string
}

let editorErrorHandler: ((error: EditorError) => void) | undefined

/**
 * The host's handler for editors' Report on GitHub: the shell page's, or an editor
 * frame's, which opens the issue page, copies the report and has the shell say so. `undefined` removes it.
 */
export function setEditorErrorHandler(handler: ((error: EditorError) => void) | undefined): void {
  editorErrorHandler = handler
}

// PlatformError codes (errors.ts) that refuse what the user chose, not a fault of the app
const INPUT_CODES = new Set<string>([
  'read-denied',
  'wrong-extension',
  'not-a-package',
  'newer-package',
  'newer-file',
  'other-kind',
] satisfies PlatformErrorCode[])

/**
 * Whether an error is about the user's own input (a file name, a folder they picked), which
 * is told, never reported (docs/spec/quality.md, Bug reports): a platform error with such a
 * code, or one the shell marked `input` for an editor frame, also as another error's cause.
 */
export function isInputError(error: unknown): boolean {
  for (let at = error, depth = 0; at && typeof at === 'object' && depth < 5; depth++) {
    const { code, input, cause } = at as { code?: unknown; input?: unknown; cause?: unknown }
    if (input === true || (typeof code === 'string' && INPUT_CODES.has(code))) return true
    at = cause
  }
  return false
}

/** Whether an editor may offer Report on GitHub for `error`: a host takes the report, and the
 * error is no refusal of the user's own input. */
export const canCopyEditorError = (error?: unknown): boolean =>
  !!editorErrorHandler && !isInputError(error)

/**
 * The one Report on GitHub action of the editors' own error toasts and status errors
 * (Docs, Sheets, Slides and Design, Music, Code & Text): the host builds the report,
 * opens the issue page, copies it and says where else to send it.
 */
export function copyEditorError(error: unknown, editor?: string): void {
  editorErrorHandler?.({ ...errorDetails(error), ...(editor ? { editor } : {}) })
}
