// SPDX-License-Identifier: Apache-2.0
// Choosing rows in both Layers lists (docs/spec/image-editor.md, Layer model › Several layers).
import { longPress } from '@gladoffice/ui/long-press'

export type Pick = 'toggle' | 'range' | undefined

const mod = (e: MouseEvent | KeyboardEvent) => e.ctrlKey || e.metaKey
/** what a click on a layer's name does beside its own row */
export const pickOf = (e: MouseEvent | KeyboardEvent): Pick =>
  mod(e) ? 'toggle' : e.shiftKey ? 'range' : undefined

/**
 * The list's keys, once the keyboard brought the focus into it: after a click the arrows are the
 * Move tool's. The editor takes its keys at the window first, so it leaves the arrows of a list
 * marked `data-pe-keys` alone (editor/keys.ts).
 */
export const rowKeys = (select: (index: number, pick: Pick) => void) => (list: HTMLElement) => {
  let pressed = false
  const press = () => {
    pressed = true
    delete list.dataset.peKeys
    // the browser moves the focus right after the press
    setTimeout(() => (pressed = false))
  }
  const focus = () => {
    if (!pressed) list.dataset.peKeys = ''
  }
  const key = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement
    const row = target.closest<HTMLElement>('[data-pe-layer]')
    if (!row || target.matches('input') || e.altKey) return
    const up = e.key === 'ArrowUp'
    if ((up || e.key === 'ArrowDown') && !mod(e) && 'peKeys' in list.dataset) {
      e.preventDefault()
      const next = (up ? row.previousElementSibling : row.nextElementSibling) as HTMLElement | null
      if (!next) return
      next.querySelector<HTMLElement>('.pe-layer-name')?.focus()
      select(Number(next.dataset.peLayer), pickOf(e))
    } else if (e.key === 'Enter' && target.matches('.pe-layer-name') && pickOf(e)) {
      e.preventDefault()
      select(Number(row.dataset.peLayer), pickOf(e))
    }
  }
  list.addEventListener('pointerdown', press)
  list.addEventListener('focusin', focus)
  list.addEventListener('keydown', key)
  return () => {
    list.removeEventListener('pointerdown', press)
    list.removeEventListener('focusin', focus)
    list.removeEventListener('keydown', key)
  }
}

/**
 * A finger on a row's name or thumbnail: held, it adds the layer or takes it out, and so does a
 * tap while `several` are chosen. It runs before the buttons' own clicks.
 */
export const rowTouch =
  (select: (index: number, pick: Pick) => void, several: () => boolean) => (list: HTMLElement) => {
    let row: HTMLElement | null = null
    let held = false
    const toggle = () => select(Number(row!.dataset.peLayer), 'toggle')
    const hold = () => {
      if (!held) toggle()
      held = true
    }
    const down = (e: PointerEvent) => {
      const on = (e.target as Element).closest('button.pe-layer-name, [data-pe-layer-thumb]')
      row = e.pointerType === 'touch' ? (on?.closest<HTMLElement>('[data-pe-layer]') ?? null) : null
      held = false
      if (row) longPress(e, hold)
    }
    const click = (e: MouseEvent) => {
      // detail 0: a key's click, after an earlier finger
      if (!row || !e.detail || !(held || several())) return
      e.stopPropagation()
      if (!held) toggle()
    }
    // Android's, which ends the long press and may come before it
    const menu = (e: MouseEvent) => {
      if (!row) return
      e.preventDefault()
      hold()
    }
    const cancel = () => (row = null)
    list.addEventListener('pointerdown', down)
    list.addEventListener('pointercancel', cancel)
    list.addEventListener('click', click, true)
    list.addEventListener('contextmenu', menu)
    return () => {
      list.removeEventListener('pointerdown', down)
      list.removeEventListener('pointercancel', cancel)
      list.removeEventListener('click', click, true)
      list.removeEventListener('contextmenu', menu)
    }
  }
