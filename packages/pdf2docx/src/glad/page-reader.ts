// SPDX-License-Identifier: Apache-2.0
import type * as extract from '../extract'

/** what the shared page loop (../pipeline.ts) asks of the reader of the pages */
export type PageReader = Pick<
  typeof extract,
  | 'extractPage'
  | 'readDocMetadata'
  | 'renderPageByIndexPng'
  | 'renderPageWithoutTextPng'
  | 'withPdfDocument'
>
