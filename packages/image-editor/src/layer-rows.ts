// SPDX-License-Identifier: Apache-2.0
// Choosing rows in both Layers lists (docs/spec/image-editor.md, Layer model › Several layers).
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
