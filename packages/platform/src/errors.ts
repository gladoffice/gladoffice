// SPDX-License-Identifier: Apache-2.0
import type { AgentErrorCode } from './agent'
import { errorName } from './browser-limit'

// the errors an editor throws, in a module of their own (browser-limit.ts)
export {
  BrowserLimitError,
  EditorNotReadyError,
  SaveRefusedError,
  isBrowserLimit,
  isEditorNotReady,
  isSaveRefused,
} from './browser-limit'

/** Stable for the UI: the shell shows each code in the user's language (docs/spec/shell.md). */
export type PlatformErrorCode =
  | 'cancelled'
  | 'permission-denied'
  /** the user did not let the browser read a recent file */
  | 'read-denied'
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
  /** the file is not as last read or written here: a save asks first (shell.md, Saving) */
  | 'changed-on-disk'
  | 'other-kind'
  /** a desktop save refused: the replaced file's permissions could not be kept (Windows) */
  | 'permissions-not-kept'
  /** a save refused: another program holds the file (Windows), or the browser cannot lock it */
  | 'file-in-use'
  /** a save refused: the file's drive or folder is not there */
  | 'folder-missing'
  /** a save refused: the file's disk has no room (`quota-exceeded` is the browser's own storage) */
  | 'disk-full'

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

export class UnsupportedCapabilityError extends PlatformError {
  constructor(capability: string) {
    super(`${capability} is not available in this browser.`, 'unsupported', capability)
    this.name = 'UnsupportedCapabilityError'
  }
}

/** A failure the editor explains to an AI; its message reaches the model. Other throws do not. */
export class AgentSurfaceError extends Error {
  readonly code: AgentErrorCode
  constructor(code: AgentErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export function isPlatformCancellation(error: unknown): boolean {
  return error instanceof PlatformCancelledError || errorName(error) === 'AbortError'
}

/** A Save refused, as another program changed the file (docs/spec/shell.md, A file changed on disk). */
export const isChangedOnDisk = (error: unknown): error is PlatformError =>
  (error as { code?: unknown } | null)?.code === 'changed-on-disk'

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
  // another program, or another tab of the browser, writes the file
  if (name === 'NoModificationAllowedError')
    return new PlatformError(
      'The file is in use by another program — try again.',
      'file-in-use',
      operation,
      { cause: error },
    )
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
