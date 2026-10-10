// SPDX-License-Identifier: Apache-2.0
/**
 * Types shared by the attachment extractor and its Office worker. Kept free of parser
 * imports so code that only types attachments does not pull the parsers into its
 * type-check (docs/spec/ai-local-attachments.md).
 */
export type OfficeKind = 'docx' | 'pptx' | 'xlsx'

export interface OfficeWorkerRequest {
  kind: OfficeKind
  bytes: Uint8Array
  maxChars: number
}
export type OfficeWorkerResponse = { ok: true; text: string } | { ok: false }
