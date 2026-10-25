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

export function formatErrorReport(report: ErrorReport): string {
  const stack =
    report.stack && report.stack.length > MAX_STACK
      ? `${report.stack.slice(0, MAX_STACK)}…`
      : report.stack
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
