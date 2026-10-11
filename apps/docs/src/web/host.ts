// SPDX-License-Identifier: Apache-2.0
import type { OfficeFile } from '@gladoffice/platform'

export type ComparisonFile = Pick<OfficeFile, 'name' | 'bytes'>
export interface DocsSerialization {
  bytes: Uint8Array
  name: string
}
export interface DocsWebHost {
  pickComparisonFile(): Promise<ComparisonFile | null>
  register(serializer: () => Promise<DocsSerialization>): () => void
  onDirty(dirty: boolean): void
  /** Ask the shell to Save or Save As; the shell then captures the document itself. */
  requestSave(saveAs: boolean): void
}
export function getDocsWebHost(): DocsWebHost | undefined {
  return (window as Window & { __gladofficeDocs?: DocsWebHost }).__gladofficeDocs
}
export function setDocsWebHost(host: DocsWebHost | undefined): void {
  ;(window as Window & { __gladofficeDocs?: DocsWebHost }).__gladofficeDocs = host
}
