// SPDX-License-Identifier: Apache-2.0
/** Stable for the UI: the shell shows each code in the user's language (docs/spec/shell.md). */
export type PlatformErrorCode =
  | 'cancelled'
  | 'permission-denied'
  | 'quota-exceeded'
  | 'storage-unavailable'
  | 'storage-blocked'
  | 'unsupported'
  | 'wrong-extension'
  | 'io-error'
  | 'not-a-package'
  | 'newer-package'
  | 'newer-file'
  | 'unchecked-target'
  | 'other-kind'
  /** a desktop save refused: the replaced file's permissions could not be kept (Windows) */
  | 'permissions-not-kept'
  /** a desktop save refused: another program holds the file (Windows) */
  | 'file-in-use'

export class PlatformError extends Error {
  readonly code: PlatformErrorCode
  readonly operation: string
  /** What the code's text needs: `extension` (wrong-extension), `detail` (io-error). */
  readonly params: Record<string, string>
  // plain fields, no parameter properties: Node's type stripping loads this file in the tools
  // (tools/verify-mp4.mjs) and refuses them
  constructor(
    message: string,
    code: PlatformErrorCode,
    operation: string,
    options?: ErrorOptions & { params?: Record<string, string> },
  ) {
    super(message, options)
    this.name = 'PlatformError'
    this.code = code
    this.operation = operation
    this.params = options?.params ?? {}
  }
}

export class PlatformCancelledError extends PlatformError {
  constructor(operation: string, cause?: unknown) {
    super('The file operation was cancelled. Your document is unchanged.', 'cancelled', operation, {
      cause,
    })
    this.name = 'PlatformCancelledError'
  }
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

export class UnsupportedCapabilityError extends PlatformError {
  constructor(capability: string) {
    super(`${capability} is not available in this browser.`, 'unsupported', capability)
    this.name = 'UnsupportedCapabilityError'
  }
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

export function isPlatformCancellation(error: unknown): boolean {
  return error instanceof PlatformCancelledError || errorName(error) === 'AbortError'
}

function errorName(error: unknown): string | undefined {
  return error && typeof error === 'object' && 'name' in error ? String(error.name) : undefined
}

export function platformError(error: unknown, operation: string): PlatformError {
  if (error instanceof PlatformError) return error
  const name = errorName(error)
  if (name === 'QuotaExceededError') {
    return new PlatformError(
      'Browser storage is full. Download your document before clearing storage or closing this tab.',
      'quota-exceeded',
      operation,
      { cause: error },
    )
  }
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return new PlatformError(
      'The browser denied permission. Your document remains open; allow access or use Save As.',
      'permission-denied',
      operation,
      { cause: error },
    )
  }
  const detail = error instanceof Error ? error.message : String(error)
  return new PlatformError(`${operation} failed: ${detail}`, 'io-error', operation, {
    cause: error,
    params: { detail },
  })
}
