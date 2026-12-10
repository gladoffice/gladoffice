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

const cut = (stack: string | undefined) =>
  stack && stack.length > MAX_STACK ? `${stack.slice(0, MAX_STACK)}…` : stack

let knownFileNames: () => string[] = () => []

/**
 * The names of the files this page or frame has open, left out of every report: the
 * shell registers its tabs' names, an editor frame its own file's. `undefined` removes it.
 */
export function setReportFileNames(names: (() => string[]) | undefined): void {
  knownFileNames = names ?? (() => [])
}

const reportFileNames = (): string[] => knownFileNames()

// a word or quoted name that ends like a user's file (not the app's own .js/.css)
const FILE_EXTENSIONS =
  'docx?|docm|dotx|xlsx|xlsm|xlsb|xls|xltx|csv|tsv|pptx|pptm|ppsx|potx|ppt|pdf|odt|ods|odp|rtf|txt|md|markdown|html?|xml|json|ya?ml|toml|epub|glad|gladmusic|musicxml|mxl|midi?|abc|zip|heic|heif|avif|jxl|png|jpe?g|gif|webp|bmp|tiff?|svg|psd|mp3|wav|flac|ogg|opus|m4a|aac|mp4|webm|mov|mkv|srt|vtt'
const QUOTED_FILE = new RegExp(
  `(["“'‘«])[^"”'’»\\n]{1,200}\\.(?:${FILE_EXTENSIONS})(["”'’»])`,
  'giu',
)
const BARE_FILE = new RegExp(
  `(?<![\\w/.\\\\%-])[\\p{L}\\p{N}_-][\\p{L}\\p{N}_.()-]*\\.(?:${FILE_EXTENSIONS})(?![\\p{L}\\p{N}_])`,
  'giu',
)

/**
 * Leave file names and paths out of a report's text (docs/spec/quality.md, Bug reports):
 * the known names (with and without their extension), names that end like a document or
 * picture, `blob:`, `data:` and `file:` URLs, and home-folder or drive paths.
 */
function withoutFileNames(text: string, fileNames: string[] = reportFileNames()): string {
  const names = new Set<string>()
  for (const raw of fileNames) {
    const name = raw.trim()
    // a name this short would blank out ordinary words
    if (name.length < 3) continue
    names.add(name)
    names.add(encodeURIComponent(name))
    const stem = name.replace(/\.[^.\s]{1,10}$/, '')
    if (stem !== name && stem.length >= 3) names.add(stem)
  }
  let out = text
  for (const name of [...names].sort((a, b) => b.length - a.length))
    out = out.split(name).join('<file>')
  return out
    .replace(/\bblob:[^\s)'"]+/g, 'blob:<url>')
    .replace(/(?<![\w-])data:(?:[\w.+-]+\/[\w.+-]+)?[;,][^\s)'"]*/gi, 'data:<…>')
    .replace(/\bfile:\/\/[^\s)'"]+/gi, 'file:<path>')
    .replace(/(?<![\w.:/-])\/(?:home|Users)\/[^\s)'"]+/g, '<path>')
    .replace(/(?<![\w])[A-Za-z]:\\[^\s)'"]+/g, '<path>')
    .replace(QUOTED_FILE, '$1<file>$2')
    .replace(BARE_FILE, '<file>')
}

/** The report with every text field cleared of file names. */
function cleared(report: ErrorReport): ErrorReport {
  const names = report.fileNames ?? reportFileNames()
  const clear = (text: string | undefined) =>
    text === undefined ? undefined : withoutFileNames(text, names)
  const last = report.lastUncaught
  const stack = clear(report.stack)
  const lastStack = clear(last?.stack)
  return {
    ...report,
    message: clear(report.message)!,
    ...(stack !== undefined ? { stack } : {}),
    lastUncaught: last && {
      ...last,
      message: clear(last.message)!,
      ...(lastStack !== undefined ? { stack: lastStack } : {}),
    },
  }
}

/** The last uncaught error, unless it is the one reported. */
function otherUncaught(report: ErrorReport): RecordedError | undefined {
  const last = report.lastUncaught
  return last && !(last.message === report.message && (last.stack ?? '') === (report.stack ?? ''))
    ? last
    : undefined
}

export function formatErrorReport(raw: ErrorReport): string {
  const lastShown = otherUncaught(raw)
  const report = cleared(raw)
  const last = lastShown && report.lastUncaught
  const stack = cut(report.stack)
  const lastStack = cut(last?.stack)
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
    ...(last
      ? [
          '',
          `Last uncaught error (${last.time.toISOString()}): ${last.message}`,
          ...(lastStack ? [lastStack] : []),
        ]
      : []),
    '',
    'No document content is included.',
  ]
  return lines.join('\n')
}

/** A short "Browser N on System" read from a user agent; "unknown" when it says nothing. */
export function browserAndSystem(userAgent: string): string {
  const major = (pattern: RegExp) => userAgent.match(pattern)?.[1]
  const browser =
    (major(/Edg(?:e|A|iOS)?\/(\d+)/) && `Edge ${major(/Edg(?:e|A|iOS)?\/(\d+)/)}`) ||
    (major(/OPR\/(\d+)/) && `Opera ${major(/OPR\/(\d+)/)}`) ||
    (major(/(?:Firefox|FxiOS)\/(\d+)/) && `Firefox ${major(/(?:Firefox|FxiOS)\/(\d+)/)}`) ||
    (major(/(?:Chrome|CriOS)\/(\d+)/) && `Chrome ${major(/(?:Chrome|CriOS)\/(\d+)/)}`) ||
    (/Safari\//.test(userAgent) && major(/Version\/(\d+(?:\.\d+)?)/)
      ? `Safari ${major(/Version\/(\d+(?:\.\d+)?)/)}`
      : '')
  const system = /Windows/.test(userAgent)
    ? 'Windows'
    : /Android/.test(userAgent)
      ? 'Android'
      : /iPhone|iPad|iPod/.test(userAgent)
        ? 'iOS'
        : /CrOS/.test(userAgent)
          ? 'ChromeOS'
          : /Mac OS X|Macintosh/.test(userAgent)
            ? 'macOS'
            : /Linux/.test(userAgent)
              ? 'Linux'
              : ''
  return [browser, system].filter(Boolean).join(' on ') || 'unknown'
}

const MAX_ISSUE_URL = 8000
const MAX_TITLE = 80

/** The first `count` characters (whole code points) of a text, with "…" when cut. */
function codePoints(text: string, count: number): string {
  const points = Array.from(text)
  return points.length > count ? `${points.slice(0, count).join('')}…` : text
}

/**
 * The prefilled GitHub new-issue page for a report (docs/spec/quality.md, Bug reports):
 * a title naming the editor and the error, and a Markdown body that starts with the
 * user's own "What I did". The whole address stays within 8,000 characters: the stack
 * is cut first, then the last uncaught error's stack, then the messages.
 */
export function issueUrl(raw: ErrorReport): string {
  const lastShown = otherUncaught(raw)
  const report = cleared(raw)
  const last = lastShown && report.lastUncaught
  const editor = report.editor || 'shell'
  const firstLine = report.message.split('\n')[0]!.trim()
  const prefix = `[${editor}] `
  const title = codePoints(prefix + firstLine, MAX_TITLE - 1)
  const fence = (text: string) => ['````', text, '````']
  const build = (message: string, stack?: string, lastMessage?: string, lastStack?: string) => {
    const body = [
      '### What I did',
      '',
      '_Describe what you were doing when the error appeared._',
      '',
      '### Error',
      '',
      ...fence(message),
      ...(stack ? ['', '### Stack', '', ...fence(stack)] : []),
      '',
      '### Environment',
      '',
      `- Version: ${report.version || 'unknown'}`,
      `- Browser: ${browserAndSystem(report.userAgent)}`,
      `- User agent: \`${report.userAgent}\``,
      ...(report.language ? [`- Language: ${report.language}`] : []),
      `- Editor: ${editor}`,
      `- Time: ${(report.time ?? new Date()).toISOString()}`,
      ...(last
        ? [
            '',
            `### Last uncaught error (${last.time.toISOString()})`,
            '',
            ...fence([lastMessage, lastStack].filter(Boolean).join('\n')),
          ]
        : []),
      '',
      'No document content or file names are included.',
    ].join('\n')
    return `${BUG_REPORT_ISSUES}/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`
  }
  // each part in turn is cut to the most code points that still fit
  const parts: string[] = [
    report.message,
    cut(report.stack) ?? '',
    last?.message ?? '',
    cut(last?.stack) ?? '',
  ]
  const make = () => build(parts[0]!, parts[1] || undefined, parts[2], parts[3] || undefined)
  for (const index of [1, 3, 0, 2]) {
    if (make().length <= MAX_ISSUE_URL) break
    const full = parts[index]!
    let low = 0
    let high = Array.from(full).length
    while (low < high) {
      const mid = Math.ceil((low + high) / 2)
      parts[index] = codePoints(full, mid)
      if (make().length <= MAX_ISSUE_URL) low = mid
      else high = mid - 1
    }
    parts[index] = low > 0 ? codePoints(full, low) : ''
  }
  return make()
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
