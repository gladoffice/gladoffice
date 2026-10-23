// SPDX-License-Identifier: Apache-2.0
// The Layout popover's, the Position fields' and the auto-layout keys' writes on the open
// page, each one undo step (docs/spec/editors.md, Auto layout and breakpoints).
import type { Breakpoint, LayoutOverride, Page } from '../../types'
import { editor } from '../../store/editorStore.svelte'
import {
  inAutoLayout,
  reorder,
  focalFromClick,
  resetElement,
  resetField,
  setAutoLayout,
  setCtaBar,
  setHiddenAt,
  writeAt,
  type FieldPath,
  type TargetId,
} from './ops'
import { preview } from './preview.svelte'
import { convertPage } from '../../layout/convert'
import { storedMeasure } from './measure'

/** the open page replaced by `fn(page)`, one undo step (the store relays it out) */
function commit(fn: (page: Page) => Page): boolean {
  const i = editor.pageIndex
  const page = editor.doc.pages[i]
  if (!page) return false
  const next = fn(page)
  if (next === page) return false
  editor.mapDocument((d) => {
    d.pages[i] = next
  })
  return true
}

/** `patch` at the breakpoint being previewed (desktop: the element's own fields) */
export const writeLayout = (id: TargetId, patch: LayoutOverride) =>
  commit((p) => writeAt(p, id, preview.bp, patch))

export const resetLayoutField = (id: TargetId, bp: Breakpoint, path: FieldPath) =>
  commit((p) => resetField(p, id, bp, path))

export const resetLayoutElement = (id: TargetId, bp: Breakpoint) =>
  commit((p) => resetElement(p, id, bp))

export const hideAt = (id: string, bp: Breakpoint, hidden: boolean) =>
  commit((p) => setHiddenAt(p, id, bp, hidden))

export const moveInLayout = (id: string, delta: number) =>
  commit((p) => reorder(p, id, delta, preview.bp))

/** a website's or an app's group (an app converts without website breakpoints) */
export const toggleAutoLayout = (id: string, on: boolean) =>
  commit((p) =>
    setAutoLayout(p, id, on, storedMeasure, {
      kind: preview.kind === 'app' ? 'app' : 'site',
      designWidth: editor.doc.width,
    }),
  )

/** the one selected element sits in auto layout at the previewed width (arrow keys reorder) */
export function selectedInAutoLayout(): string | null {
  if (editor.selection.length !== 1) return null
  const id = editor.selection[0]!
  return inAutoLayout(editor.page, id, preview.bp) ? id : null
}

/**
 * Shift+A: one group gets auto layout; several elements are grouped first, both in one
 * undo step. False when there is nothing to do (no selection, or one non-group element).
 */
export function addAutoLayoutToSelection(): boolean {
  if (preview.bp !== 'desktop') return false
  const sel = editor.selectedElements
  if (!sel.length) return false
  if (sel.length === 1) {
    const g = sel[0]!
    return g.type === 'group' && !g.autoLayout && toggleAutoLayout(g.id, true)
  }
  editor.beginGesture()
  try {
    editor.groupSelection()
    const g = editor.selectedElements[0]
    if (g?.type === 'group') toggleAutoLayout(g.id, true)
  } finally {
    editor.endGesture()
  }
  return true
}

/**
 * The open page converted to auto layout by the converter (docs/spec/auto-layout.md,
 * Converter), one undo step. A page the converter cannot relay out within 2 px of its
 * design stays as it is: false.
 */
export function convertOpenPage(): boolean {
  const page = editor.page
  if (!page || page.autoLayout) return false
  const { page: next, drift } = convertPage(page, editor.doc.width, storedMeasure, {
    kind: preview.kind === 'app' ? 'app' : 'site',
  })
  if (drift > 2) return false
  return commit(() => next)
}

/** a page's sticky call to action on phone: this element, or none */
export const stickyCallToAction = (id: string | null) => commit((p) => setCtaBar(p, id))

/** the focal point of a picture, from a click at (`fx`, `fy`) of its box: shared by every width */
export function setFocalPoint(id: string, fx: number, fy: number) {
  const el = editor.selectedElements.find((e) => e.id === id)
  if (el?.type !== 'image') return
  const { cropX, cropY } = focalFromClick(el, fx, fy)
  editor.updateElements([id], { cropX, cropY })
}
