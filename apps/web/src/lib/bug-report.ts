// SPDX-License-Identifier: Apache-2.0
// Report on GitHub (docs/spec/quality.md, Bug reports): the click opens a prefilled GitHub
// new-issue page in a new tab and copies the same report; the user decides whether to
// submit or send it. No request is made.
import {
  BUG_REPORT_EMAIL,
  BUG_REPORT_ISSUES,
  copyText,
  formatErrorReport,
  issueUrl,
  lastUncaughtError,
  setEditorErrorHandler,
  setReportFileNames,
  watchUncaughtErrors,
  type ErrorReport,
} from '@gladoffice/platform/error-report'
import { version } from '../brand'
import { currentLang, t } from '../i18n/runtime.svelte'
import { notify } from './notices.svelte'

export { BUG_REPORT_EMAIL, BUG_REPORT_ISSUES }

export interface ShellError {
  /** the editor kind the error belongs to; none for the shell itself */
  editor?: string | undefined
  message: string
  stack?: string | undefined
}

function shellErrorReport(error: ShellError): ErrorReport {
  return {
    version,
    userAgent: globalThis.navigator?.userAgent ?? '',
    language: currentLang(),
    ...(error.editor ? { editor: error.editor } : {}),
    message: error.message,
    ...(error.stack ? { stack: error.stack } : {}),
    lastUncaught: lastUncaughtError(),
  }
}

/** Open an issue page in a new tab; it must run in the user's click, before any await. */
function openIssue(url: string): void {
  window.open(url, '_blank', 'noopener,noreferrer')
}

/**
 * Say that the issue page opened and where else the copied report can go; its action
 * opens the same page again, for when a popup blocker stopped it. An address that is not
 * a GitHub new-issue page of ours falls back to the issue list.
 */
export function errorDetailsCopied(copied: boolean, url: string): void {
  const href = url.startsWith(`${BUG_REPORT_ISSUES}/new?`) ? url : BUG_REPORT_ISSUES
  notify(
    () => t(copied ? 'errorDetailsCopied' : 'errorDetailsCopyFailed', { email: BUG_REPORT_EMAIL }),
    false,
    { label: () => t('openIssues'), href },
  )
}

/** Open the prefilled issue page, copy the report and say so. */
export async function reportError(error: ShellError): Promise<boolean> {
  const report = shellErrorReport(error)
  const url = issueUrl(report)
  openIssue(url)
  const copied = await copyText(formatErrorReport(report))
  errorDetailsCopied(copied, url)
  return copied
}

/**
 * The shell page keeps its last uncaught error for the next report, leaves its open
 * files' names out of every report, and reports the errors of the editors it runs itself
 * (Code & Text, Music); editor frames report their own (editor-runtime.ts).
 */
export function startErrorReports(
  activeEditor: () => string | undefined,
  openFileNames: () => string[],
): void {
  watchUncaughtErrors(window)
  setReportFileNames(openFileNames)
  setEditorErrorHandler(
    ({ editor, ...error }) => void reportError({ editor: editor ?? activeEditor(), ...error }),
  )
}
