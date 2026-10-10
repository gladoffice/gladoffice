// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import { editor, findElement } from '../store/editorStore.svelte'
import type { CanvasElement } from '../types'
import { shapeById } from '../data/shapes'
import { t } from '../i18n'
import { clamp, elementAabb, unionRects } from '../utils/geometry'
import { toast } from './overlays.svelte'
import { pageHeight } from '../utils/pages'

/**
 * User-level actions shared by the toolbar, keyboard shortcuts, the context
 * menu and the command palette, so each behaves identically everywhere.
 */

const CASCADE = 24

/** Size factor for defaults (type size, shape size) relative to a 1080px design */
export function designScale(): number {
  const { doc } = editor
  return clamp(Math.min(doc.width, doc.height) / 1080, 0.35, 3)
}

/** A new shape's side: a third of a 1080 px page's height, never past the page. */
export function shapeSize(): number {
  const { doc } = editor
  return Math.round(Math.min(300 * designScale(), doc.width * 0.4, doc.height * 0.8))
}

/** Center of the part of the page currently visible on screen (page coords). */
export function visibleCenter(): { x: number; y: number } {
  const { doc, page, zoom, pan, viewportSize } = editor
  const height = pageHeight(doc, page)
  if (!viewportSize.width || !zoom) return { x: doc.width / 2, y: height / 2 }
  const x0 = clamp(-pan.x / zoom, 0, doc.width)
  const y0 = clamp(-pan.y / zoom, 0, height)
  const x1 = clamp((viewportSize.width - pan.x) / zoom, 0, doc.width)
  const y1 = clamp((viewportSize.height - pan.y) / zoom, 0, height)
  if (x1 - x0 < 1 || y1 - y0 < 1) return { x: doc.width / 2, y: height / 2 }
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }
}

/**
 * Position freshly created elements (as a unit) on the visible part of the
 * page, stepping diagonally until they no longer land exactly on top of an
 * element that is already there — repeated inserts cascade instead of stacking.
 */
function placeNew<T extends CanvasElement>(els: T[]): T[] {
  if (!els.length) return els
  const box = unionRects(els.map(elementAabb))
  const c = visibleCenter()
  let dx = c.x - (box.x + box.width / 2)
  let dy = c.y - (box.y + box.height / 2)
  const taken = editor.page.elements.map(elementAabb)
  for (let i = 0; i < 30; i++) {
    const x = box.x + dx
    const y = box.y + dy
    if (!taken.some((r) => Math.abs(r.x - x) < 2 && Math.abs(r.y - y) < 2)) break
    dx += CASCADE * designScale()
    dy += CASCADE * designScale()
  }
  for (const el of els) {
    el.x = Math.round(el.x + dx)
    el.y = Math.round(el.y + dy)
  }
  return els
}

/** a new shape in the document's default look (Set as Default Shape) */
export function withDefaultShape<T extends CanvasElement>(el: T): T {
  const look = editor.doc.defaultShape
  if (el.type !== 'shape' || !look) return el
  // a line-like preset (brackets, arcs) keeps its outline look: no fill
  const line = shapeById(el.shapeId).outline
  return { ...el, ...structuredClone(look), ...(line ? { fill: el.fill } : {}) }
}

/** Add elements at a sensible spot; text can open straight into editing. */
export function insertElements(els: CanvasElement[], opts: { edit?: boolean } = {}) {
  editor.addElements(placeNew(els.map(withDefaultShape)))
  if (opts.edit && els.length === 1 && els[0].type === 'text') editor.startTextEdit(els[0].id)
}

/** Delete with an "Undo" affordance in the toast. */
export function deleteWithUndo(ids: string[]) {
  const count = ids.filter((id) => findElement(editor.page, id)).length
  if (!count) return
  editor.deleteElements(ids)
  toast(count === 1 ? t('Element deleted') : t('{count} elements deleted', { count }), {
    action: { label: t('Undo'), onClick: () => editor.undo() },
  })
}

export function copyStyleAction() {
  if (editor.copyStyle()) toast(t('Style copied — select elements and paste style'))
}

export function pasteStyleAction() {
  if (!editor.copiedStyle) {
    toast(t('Copy a style first'))
    return
  }
  editor.pasteStyle()
}

export function deletePageWithUndo(index: number) {
  if (editor.doc.pages.length <= 1) return
  editor.deletePage(index)
  toast(t('Page deleted'), {
    action: { label: t('Undo'), onClick: () => editor.undo() },
  })
}

/** Format Background from a menu: the page toolbar's own popover (nothing selected) */
export function clickFormatBackground() {
  document.querySelector<HTMLElement>('[data-format-background]')?.click()
}

/** Change Background Picture: a picture file, stretched over the current page */
export function pickBackgroundPicture() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/png,image/jpeg,image/gif,image/webp,image/bmp,image/svg+xml'
  input.onchange = () => {
    const file = input.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const image = editor.page.backgroundImage
      editor.setPageBackgroundImage({
        src: reader.result as string,
        mode: 'stretch',
        ...(image?.transparency ? { transparency: image.transparency } : {}),
      })
    }
    reader.readAsDataURL(file)
  }
  input.click()
}
