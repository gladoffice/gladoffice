// SPDX-License-Identifier: Apache-2.0
export type PlatformErrorCode =
  | 'cancelled'
  | 'permission-denied'
  | 'quota-exceeded'
  | 'storage-unavailable'
  | 'unsupported'
  | 'io-error'

export class PlatformError extends Error {
  constructor(
    message: string,
    readonly code: PlatformErrorCode,
    readonly operation: string,
    options?: ErrorOptions,
  ) {
    super(message, options)
    this.name = 'PlatformError'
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

export function unsupportedCapability(capability: string): never {
  throw new UnsupportedCapabilityError(capability)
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
  if (name === 'AbortError') return new PlatformCancelledError(operation, error)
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
  })
}
