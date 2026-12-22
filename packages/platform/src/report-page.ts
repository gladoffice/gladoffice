// SPDX-License-Identifier: Apache-2.0
/**
 * The text of a bug report and its prefilled GitHub issue page (docs/spec/quality.md, Bug
 * reports). Only a click on Report on GitHub needs it, so `loadReportPage` (error-report.ts)
 * fetches it after the first paint.
 */
import {
  BUG_REPORT_ISSUES,
  reportFileNames,
  type ErrorReport,
  type RecordedError,
} from './error-report'
import { reportMessage, reportStack } from './report-text'

const MAX_STACK = 4000

const cut = (stack: string | undefined) =>
  stack && stack.length > MAX_STACK ? `${stack.slice(0, MAX_STACK)}…` : stack

/** The report with its messages and stacks cleared of names, paths and document text. */
function cleared(report: ErrorReport): ErrorReport {
  const names = report.fileNames ?? reportFileNames()
  const clear = <T extends { message: string; stack?: string }>(error: T): T => ({
    ...error,
    message: reportMessage(error.message, names),
    ...(error.stack === undefined ? {} : { stack: reportStack(error.stack, names) }),
  })
  return { ...clear(report), lastUncaught: report.lastUncaught && clear(report.lastUncaught) }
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
