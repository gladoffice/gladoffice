// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
export interface SchemaProblem {
  part: string
  message: string
}
export function xmllintAvailable(): boolean
export function mcePreprocess(xml: string, opts?: { choice?: boolean }): string
export function validatePptx(input: string | Uint8Array): Promise<SchemaProblem[]>
/** the same gate for any package: docx, xlsx and pptx parts */
export function validateOoxml(input: string | Uint8Array): Promise<SchemaProblem[]>
export function newProblems(base: SchemaProblem[], edited: SchemaProblem[]): SchemaProblem[]
