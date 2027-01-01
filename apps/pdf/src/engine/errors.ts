// SPDX-License-Identifier: Apache-2.0
type PdfErrorCode =
  | 'NEEDS_PASSWORD'
  | 'WRONG_PASSWORD'
  | 'INVALID_FILE'
  | 'UNSUPPORTED_SECURITY'
  /** a digital ID whose key does not sign here (pkcs12.ts) */
  | 'UNSUPPORTED_KEY'
  | 'PAGE_LOAD'
  | 'RENDER'
  | 'SAVE'
  | 'NOT_FOUND'
  | 'INVALID_ARGUMENT'
  | 'UNSUPPORTED'
  /** `detail`, the name asked for a form field, is another field's */
  | 'NAME_TAKEN'
  | 'NAME_DOT'
  /** an outline past the read limits, which is never rewritten (bookmarks.ts) */
  | 'OUTLINE_LIMIT'
  /** a `FallbackFontError` that came from a worker */
  | 'FONT_DOWNLOAD'
  | 'FONT_COVERAGE'
  | 'OUT_OF_MEMORY'
  | 'INTERNAL';

export class PdfError extends Error {
  constructor(
    public readonly code: PdfErrorCode,
    message: string,
    public readonly detail?: unknown,
  ) {
    super(message);
    this.name = 'PdfError';
  }
}

/** Of the code callers already map; the editor recognises the class to say why. */
export class ProtectedPdfError extends PdfError {
  constructor(message: string) {
    super('UNSUPPORTED', message);
  }
}

export function isPdfError(e: unknown, code?: PdfErrorCode): e is PdfError {
  return e instanceof PdfError && (code === undefined || e.code === code);
}
