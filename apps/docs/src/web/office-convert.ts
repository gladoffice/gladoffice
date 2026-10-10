// SPDX-License-Identifier: Apache-2.0
// This build's stand-in for the workspace package `@gladoffice/office-convert`, with
// exactly its API. The converter's binaries are not hosted yet, so nothing converts
// and every conversion reports `ConverterUnavailableError`. When the package lands,
// `docs-converter.ts` imports it instead of this file (docs/spec/docs-format-entry.md).

export type ConvertFormat =
  'doc' | 'docx' | 'odt' | 'rtf' | 'ppt' | 'pptx' | 'odp' | 'xls' | 'xlsx' | 'ods'
export interface ConvertResult {
  bytes: Uint8Array
  format: ConvertFormat
  warnings: string[]
}
export interface ConvertOptions {
  signal?: AbortSignal
  onProgress?(phase: 'download' | 'start' | 'convert', fraction?: number): void
}

export class ConverterUnavailableError extends Error {
  constructor(message = 'The document converter is not available in this build.') {
    super(message)
    this.name = 'ConverterUnavailableError'
  }
}

export function canConvert(_from: ConvertFormat, _to: ConvertFormat): boolean {
  return false
}

export async function convert(
  _bytes: Uint8Array,
  _from: ConvertFormat,
  _to: ConvertFormat,
  _options?: ConvertOptions,
): Promise<ConvertResult> {
  throw new ConverterUnavailableError()
}
