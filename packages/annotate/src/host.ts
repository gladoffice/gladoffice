// SPDX-License-Identifier: Apache-2.0
/** What an editor gives Annotate (docs/spec/ai.md, Annotate for AI, One Annotate). */
import type { Params } from '@gladoffice/i18n'
import type { AgentImage } from '@gladoffice/platform'
import type { AnnotatedPage, AnnotationSet, PageWords, Point } from './payload'

/** A set as an AI receives it. */
export interface AnnotatedContent {
  page: AnnotatedPage<object>
  words: PageWords
  /** the page's number as the AI's tools count it */
  pageIndex: number
  /** the page's number as the user sees it */
  number: number
  /** the page drawn with the marks and clean, as model pictures */
  pictures(): Promise<{ annotated: AgentImage; clean: AgentImage }>
  /** whether the document is still as it was read; absent: not watched */
  isCurrent?(): boolean
}

/** The members the bar shows are read in its markup, so they follow the editor's runes. */
export interface AnnotateHost {
  /** the editor's `t`: the bar's strings are those of the artboard's dictionary */
  t(source: string, params?: Params): string
  readonly lang: string
  /** the page the bar's comment and notes belong to, at a website's or app's preview width */
  readonly page: { id: string; width?: number | undefined }
  /** where a pin placed from the keyboard goes: the selection's centre, or the page's */
  keyboardPoint(): Point
  /** null when the marked page is not the one the editor shows any more */
  content(set: AnnotationSet): AnnotatedContent | null | Promise<AnnotatedContent | null>
  /** hand the set to the in-app AI; absent without an agent host */
  readonly send?:
    | ((annotation: {
        instruction: string
        text: string
        display: string
        images: AgentImage[]
      }) => void)
    | undefined
  toast(message: string): void
  failed(message: string, error: unknown): void
}
