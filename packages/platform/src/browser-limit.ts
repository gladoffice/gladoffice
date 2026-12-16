// SPDX-License-Identifier: Apache-2.0
/**
 * The errors an editor throws that the shell recognizes by name (docs/spec/shell.md,
 * Opening): a browser limit, an editor that is not ready yet, and a refused save. A
 * module of their own (`@gladoffice/platform/browser-limit`, re-exported by the package's
 * entry), so the viewers and the image editor open without the platform's entry chunk
 * (apps/web/config/shared-helpers.ts, platformBasics).
 */

/** An error's name, read so that an error from another realm (an editor frame) counts too. */
export function errorName(error: unknown): string | undefined {
  return error && typeof error === 'object' && 'name' in error ? String(error.name) : undefined
}

/**
 * A file this browser cannot open because it lacks what the format needs (HEIC without an
 * HEVC decoder): a known limit, not a fault. The message says what to use instead, in the
 * UI language (docs/spec/shell.md, Opening).
 */
export class BrowserLimitError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'BrowserLimitError'
  }
}

/** By name, so an error from another realm (an editor frame) is recognized too. */
export function isBrowserLimit(error: unknown): boolean {
  return errorName(error) === 'BrowserLimitError'
}

/**
 * An editor declines a save or capture because its document is still opening: there is
 * nothing to save yet. The shell answers with its own "not ready" text in the user's
 * language, never this message (docs/spec/shell.md, Opening).
 */
export class EditorNotReadyError extends Error {
  constructor(message = 'The editor is not ready.') {
    super(message)
    this.name = 'EditorNotReadyError'
  }
}

export function isEditorNotReady(error: unknown): boolean {
  return errorName(error) === 'EditorNotReadyError'
}

/**
 * An editor refuses to write its document over its file (a workbook the canonical reader
 * refuses): the file stays as it was and the shell's notice offers Save As
 * (docs/spec/editors/spreadsheet.md, A refused workbook is never saved in place).
 */
export class SaveRefusedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SaveRefusedError'
  }
}

export function isSaveRefused(error: unknown): boolean {
  return errorName(error) === 'SaveRefusedError'
}
