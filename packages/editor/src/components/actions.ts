import { useEditor, findElement } from '../store/editorStore'
import type { CanvasElement } from '../types'
import { tr } from '../i18n'
import { clamp, elementAabb, unionRects } from '../utils/geometry'
import { toast } from './overlays'
import { pageHeight } from '../utils/pages'

/**
 * User-level actions shared by the toolbar, keyboard shortcuts, the context
 * menu and the command palette, so each behaves identically everywhere.
 */

const CASCADE = 24

/** Size factor for defaults (type size, shape size) relative to a 1080px design */
export function designScale(): number {
  const { doc } = useEditor.getState()
  return clamp(Math.min(doc.width, doc.height) / 1080, 0.35, 3)
}

/** Center of the part of the page currently visible on screen (page coords). */
export function visibleCenter(): { x: number; y: number } {
  const { doc, zoom, pan, viewportSize, pageIndex } = useEditor.getState()
  const height = pageHeight(doc, doc.pages[pageIndex])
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
export function placeNew<T extends CanvasElement>(els: T[]): T[] {
  if (!els.length) return els
  const { doc, pageIndex } = useEditor.getState()
  const page = doc.pages[pageIndex]
  const box = unionRects(els.map(elementAabb))
  const c = visibleCenter()
  let dx = c.x - (box.x + box.width / 2)
  let dy = c.y - (box.y + box.height / 2)
  const taken = page.elements.map(elementAabb)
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

/** Add elements at a sensible spot; text can open straight into editing. */
export function insertElements(els: CanvasElement[], opts: { edit?: boolean } = {}) {
  const s = useEditor.getState()
  s.addElements(placeNew(els))
  if (opts.edit && els.length === 1 && els[0].type === 'text') s.startTextEdit(els[0].id)
}

/** Delete with an "Undo" affordance in the toast. */
export function deleteWithUndo(ids: string[]) {
  const s = useEditor.getState()
  const page = s.doc.pages[s.pageIndex]
  const count = ids.filter((id) => findElement(page, id)).length
  if (!count) return
  s.deleteElements(ids)
  toast(count === 1 ? tr('Element deleted') : `${count} ${tr('elements deleted')}`, {
    action: { label: tr('Undo'), onClick: () => useEditor.getState().undo() },
  })
}

export function copyStyleAction() {
  if (useEditor.getState().copyStyle()) toast(tr('Style copied — select elements and paste style'))
}

export function pasteStyleAction() {
  const s = useEditor.getState()
  if (!s.copiedStyle) {
    toast(tr('Copy a style first'))
    return
  }
  s.pasteStyle()
}

export function deletePageWithUndo(index: number) {
  const s = useEditor.getState()
  if (s.doc.pages.length <= 1) return
  s.deletePage(index)
  toast(tr('Page deleted'), {
    action: { label: tr('Undo'), onClick: () => useEditor.getState().undo() },
  })
}
