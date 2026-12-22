// SPDX-License-Identifier: Apache-2.0
// Report on GitHub (docs/spec/quality.md, Bug reports): the click opens a prefilled GitHub
// new-issue page in a new tab and copies the same report; the user decides whether to
// submit or send it. No request is made.
import {
  BUG_REPORT_EMAIL,
  BUG_REPORT_ISSUES,
  lastUncaughtError,
  openErrorReport,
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
  const { url, copied } = await openErrorReport(shellErrorReport(error))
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
