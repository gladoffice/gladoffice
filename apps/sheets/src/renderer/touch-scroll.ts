// SPDX-License-Identifier: Apache-2.0
import { IRenderManagerService, Vector2, type Scene } from '@univerjs/engine-render'
import { longPress } from '@gladoffice/ui/long-press'
import type { UniverRuntime } from './univer-state'

/** the selection's outline over the cells; its fill handle keeps its own drag */
const SELECTION = /^__SpreadsheetSelection(?!FillControl)/

/**
 * A finger on the grid (docs/spec/editors/spreadsheet.md, Touch). Univer's desktop grid takes
 * a finger's drag for a mouse's and selects. Here a finger's press on the cells is withheld
 * from Univer until it is known: a drag scrolls, a tap or a press held still is handed on.
 */
export function installTouchScroll(runtime: UniverRuntime, host: HTMLElement): () => void {
  let press: { down: PointerEvent; scene: Scene; x: number; y: number; moved: boolean } | null =
    null
  let endHold = () => {}
  let handingOn = false

  /** the scene under the finger, if it is on the cells */
  const cellsUnder = (event: PointerEvent): Scene | null => {
    const id = runtime.univerAPI.getActiveWorkbook()?.getId()
    if (!id) return null
    const render = runtime.univer.__getInjector().get(IRenderManagerService).getRenderById(id)
    if (!render || event.target !== render.engine.getCanvasElement()) return null
    const over = render.scene.pick(Vector2.FromArray([event.offsetX, event.offsetY]))
    if (!over || !('oKey' in over)) return null
    return over === render.mainComponent || SELECTION.test(over.oKey) ? render.scene : null
  }

  /** Univer gets the press now, and what still comes of it */
  const handOn = () => {
    const { down } = press!
    press = null
    handingOn = true
    down.target!.dispatchEvent(new PointerEvent('pointerdown', down))
    handingOn = false
  }

  const onPointer = (event: PointerEvent) => {
    if (handingOn || event.pointerType !== 'touch') return
    if (!press) {
      if (event.type !== 'pointerdown' || !event.isPrimary) return
      if (host.classList.contains('sheet-shape-drawing')) return
      const scene = cellsUnder(event)
      if (!scene) return
      press = { down: event, scene, x: event.clientX, y: event.clientY, moved: false }
      endHold = longPress(event, handOn)
    } else if (event.pointerId === press.down.pointerId) {
      if (event.type === 'pointermove') {
        const dx = press.x - event.clientX
        const dy = press.y - event.clientY
        press.moved ||= Math.hypot(dx, dy) >= 10
        if (press.moved) {
          press.x = event.clientX
          press.y = event.clientY
          void runtime.univerAPI.executeCommand('sheet.command.set-scroll-relative', {
            offsetX: dx / press.scene.scaleX,
            offsetY: dy / press.scene.scaleY,
          })
        }
      } else if (event.type === 'pointerup' && !press.moved) return handOn()
      else press = null
    }
    event.stopPropagation()
  }

  // Android's own long press may end the hold's timer first
  const onMenu = () => {
    if (press && !press.moved) handOn()
  }

  // on the way in, ahead of Univer's own listeners on its canvas
  const types = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const
  for (const type of types) host.addEventListener(type, onPointer, true)
  host.addEventListener('contextmenu', onMenu, true)
  return () => {
    endHold()
    for (const type of types) host.removeEventListener(type, onPointer, true)
    host.removeEventListener('contextmenu', onMenu, true)
  }
}
