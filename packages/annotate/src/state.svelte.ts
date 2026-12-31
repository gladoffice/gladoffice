// SPDX-License-Identifier: Apache-2.0
/**
 * Annotate mode's state (docs/spec/ai.md, Annotate for AI). Apart from the editor store:
 * the marks are never part of the document, its history, a save or an export.
 */
import type { AgentImage } from '@gladoffice/platform'
import {
  MAX_MARKS,
  MAX_PINS,
  type AnnotationSet,
  type Mark,
  type MarkColor,
  type MarkKind,
  type Point,
} from './payload'

export type AnnotateTool = MarkKind | 'pin'

/** A set handed to an AI: what `annotations_read` answers until the AI's change lands. */
export interface SentAnnotation {
  /** the page's number as the AI's tools count it */
  pageIndex: number
  text: string
  images: AgentImage[]
}

export class AnnotateState {
  /** the shell has an in-app provider configured */
  app = $state(false)
  /** the in-app provider's model reads pictures (docs/spec/ai.md, Pictures) */
  pictures = $state(true)
  /** the outside AIs connected through the browser bridge */
  outside = $state<string[]>([])
  /** annotate mode is on: the canvas draws marks instead of editing */
  active = $state(false)
  tool = $state<AnnotateTool>('pen')
  color = $state<MarkColor>('red')
  /** the marks being drawn, or the ones sent (then `faded`) */
  set = $state<AnnotationSet | null>(null)
  /** the set was sent: drawn faded until the AI's change lands or it is cleared */
  faded = $state(false)
  sent = $state.raw<SentAnnotation | null>(null)
  /** the pin whose note field takes the focus next */
  focusPin = $state<number | null>(null)

  /** An AI is reachable: annotate mode is offered. */
  get available(): boolean {
    return this.app || this.outside.length > 0
  }

  setApp(available: boolean, pictures = true) {
    this.app = available
    this.pictures = pictures
    if (!this.available) this.reset()
  }

  setOutside(names: readonly string[]) {
    this.outside = [...names]
    if (!this.available) this.reset()
  }

  open() {
    if (this.available) this.active = true
  }

  close() {
    this.active = false
    this.focusPin = null
  }

  toggle() {
    if (this.active) this.close()
    else this.open()
  }

  /**
   * The set for `pageId` drawn at `width` (a website's or app's preview width; absent: the
   * stored design): a new one after a Send, on another page or at another width. One set
   * at a time: a new set replaces a sent one, which an AI can then no longer read.
   */
  private setFor(pageId: string, width?: number): AnnotationSet {
    if (this.faded || !this.set || this.set.pageId !== pageId || this.set.width !== width) {
      this.faded = false
      this.sent = null
      this.focusPin = null
      this.set = { pageId, marks: [], pins: [], comment: '', ...(width ? { width } : {}) }
    }
    return this.set
  }

  /** The set to show for `pageId` at `width`: none for another page or width. */
  setOn(pageId: string, width?: number): AnnotationSet | null {
    return this.set?.pageId === pageId && this.set.width === width ? this.set : null
  }

  addMark(pageId: string, mark: Mark, width?: number): boolean {
    const set = this.setFor(pageId, width)
    if (set.marks.length >= MAX_MARKS) return false
    set.marks.push(mark)
    return true
  }

  /** A numbered pin at `point`; its index, or -1 when there are already as many as allowed. */
  addPin(pageId: string, point: Point, width?: number): number {
    const set = this.setFor(pageId, width)
    if (set.pins.length >= MAX_PINS) return -1
    set.pins.push({ x: point.x, y: point.y, color: this.color, note: '' })
    this.focusPin = set.pins.length - 1
    return set.pins.length - 1
  }

  setComment(pageId: string, comment: string, width?: number) {
    this.setFor(pageId, width).comment = comment
  }

  removePin(index: number) {
    this.set?.pins.splice(index, 1)
  }

  /** There is something to send. */
  get ready(): boolean {
    return !!this.set && !this.faded && this.set.marks.length + this.set.pins.length > 0
  }

  /** After Send: the marks fade and an AI can read the set. */
  markSent(sent: SentAnnotation) {
    this.sent = sent
    this.faded = true
    this.active = false
  }

  /** The AI's change landed: the sent set is done. */
  landed() {
    if (!this.sent && !this.faded) return
    this.sent = null
    if (this.faded) {
      this.set = null
      this.faded = false
    }
  }

  /** Clear: no marks, nothing to read. */
  clear() {
    this.set = null
    this.faded = false
    this.sent = null
    this.focusPin = null
  }

  /** No AI left, or the editor closes. */
  reset() {
    this.close()
    this.clear()
    this.tool = 'pen'
  }
}

export const annotate = new AnnotateState()
