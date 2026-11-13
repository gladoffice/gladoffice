// SPDX-License-Identifier: Apache-2.0
/**
 * @gladoffice/djvu: our own DjVu decoder (docs/spec/viewers.md, Fixed-page documents), DOM-free
 * TypeScript written from the public DjVu 3 specification.
 */
export {
  openDjvu,
  DjvuFormatError,
  DjvuIndirectError,
  DjvuPageError,
  type DjvuDocument,
  type DjvuPageInfo,
  type OpenOptions,
  type Rgba,
} from './document'
