// SPDX-License-Identifier: Apache-2.0
import type { ArtboardDocument } from '../../types'
import type { ShowTools } from './tools.svelte'

/** what the phone remote reads of a show and does to it: presenter view's or Present's */
export interface PhoneShow {
  readonly doc: ArtboardDocument
  /** the slide on show */
  readonly index: number
  /** the black screen after the last slide is on */
  readonly ended?: boolean
  /** ms since the talk began, and the time of day */
  readonly elapsed: number
  readonly now: number
  readonly tools: ShowTools
  /** as a key or the wheel: it first brings a blanked screen back */
  step(move: 'next' | 'previous'): void
  go(index: number): void
}
