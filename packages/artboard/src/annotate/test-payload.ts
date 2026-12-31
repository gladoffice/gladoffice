// SPDX-License-Identifier: Apache-2.0
/** The payload of a design's page, for the tests: page, words and set put together as the bar does. */
import {
  annotationPayload as payloadOf,
  annotationText as textOf,
  fittedAnnotation as fitted,
  type AnnotationPayload,
  type AnnotationSet,
} from '@gladoffice/annotate/payload'
import type { ArtboardDocument } from '../types'
import { annotatedPage, pageWords, type PageId } from './payload'

export const annotationPayload = (doc: ArtboardDocument, pageIndex: number, set: AnnotationSet) =>
  payloadOf(annotatedPage(doc, pageIndex), set)

export const annotationText = (payload: PageId & AnnotationPayload) =>
  textOf(payload, pageWords(payload, payload.page, payload.preview))

export function fittedAnnotation(doc: ArtboardDocument, pageIndex: number, set: AnnotationSet) {
  const page = annotatedPage(doc, pageIndex)
  return fitted(page, set, pageWords(page.id, page))
}
