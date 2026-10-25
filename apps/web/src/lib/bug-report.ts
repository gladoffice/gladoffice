// SPDX-License-Identifier: Apache-2.0
// Copy error details (docs/spec/quality.md, Bug reports): the report goes to the
// clipboard only; the user decides whether to send it. No request is made.
import {
  BUG_REPORT_EMAIL,
  BUG_REPORT_ISSUES,
  copyText,
  formatErrorReport,
  lastUncaughtError,
  setEditorErrorHandler,
  watchUncaughtErrors,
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

export function shellErrorReport(error: ShellError): string {
  return formatErrorReport({
    version,
    userAgent: globalThis.navigator?.userAgent ?? '',
    language: currentLang(),
    ...(error.editor ? { editor: error.editor } : {}),
    message: error.message,
    ...(error.stack ? { stack: error.stack } : {}),
    lastUncaught: lastUncaughtError(),
  })
}

const openIssues = {
  label: () => t('openIssues'),
  run: () => void window.open(BUG_REPORT_ISSUES, '_blank', 'noopener,noreferrer'),
}

/** Say where to send a copied report; when the clipboard refused, say so. */
export function errorDetailsCopied(copied: boolean): void {
  notify(
    () => t(copied ? 'errorDetailsCopied' : 'errorDetailsCopyFailed', { email: BUG_REPORT_EMAIL }),
    false,
    openIssues,
  )
}

/** Copy the report and say where to send it. */
export async function copyErrorDetails(error: ShellError): Promise<boolean> {
  const copied = await copyText(shellErrorReport(error))
  errorDetailsCopied(copied)
  return copied
}

/**
 * The shell page keeps its last uncaught error for the next report, and copies the
 * reports of the editors it runs itself (Code & Text, Music); editor frames copy their
 * own (editor-runtime.ts).
 */
export function startErrorReports(activeEditor: () => string | undefined): void {
  watchUncaughtErrors(window)
  setEditorErrorHandler(
    ({ editor, ...error }) => void copyErrorDetails({ editor: editor ?? activeEditor(), ...error }),
  )
}
