// SPDX-License-Identifier: Apache-2.0
export interface DocsSerialization {
  bytes: Uint8Array
  name: string
}
export interface DocsWebHost {
  register(serializer: () => Promise<DocsSerialization>): () => void
  onDirty(dirty: boolean): void
}
export function getDocsWebHost(): DocsWebHost | undefined {
  return (window as Window & { __gladofficeDocs?: DocsWebHost }).__gladofficeDocs
}
export function setDocsWebHost(host: DocsWebHost | undefined): void {
  ;(window as Window & { __gladofficeDocs?: DocsWebHost }).__gladofficeDocs = host
}
