// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { ListboxGrid } from '../src/svelte/listbox-grid.svelte'

it('left and right follow the direction: right to left, ArrowLeft goes to the next tile', async () => {
  for (const dir of ['ltr', 'rtl'] as const) {
    const grid = new ListboxGrid()
    const element = document.body.appendChild(document.createElement('div'))
    element.dir = dir
    grid.element = element
    try {
      const tiles = ['a', 'b', 'c'].map(() => {
        const tile = element.appendChild(document.createElement('div'))
        tile.setAttribute('role', 'option')
        tile.tabIndex = -1
        return tile
      })
      grid.focusTile(1, tiles.length)
      const key = (k: string) => {
        grid.onKey(new KeyboardEvent('keydown', { key: k }), tiles, () => {})
        return grid.active
      }
      expect(key('ArrowLeft')).toBe(dir === 'rtl' ? 2 : 0)
      expect(key('ArrowRight')).toBe(1)
      expect(key('ArrowRight')).toBe(dir === 'rtl' ? 0 : 2)
    } finally {
      element.remove()
    }
  }
})

it('focuses the latest tile when another move happens before the page renders', async () => {
  const reveal = vi.fn()
  const grid = new ListboxGrid(reveal)
  const element = document.body.appendChild(document.createElement('div'))
  grid.element = element
  try {
    const tiles = ['first', 'last'].map((name) => {
      const tile = element.appendChild(document.createElement('button'))
      tile.setAttribute('role', 'option')
      tile.textContent = name
      return tile
    })
    const focusLast = vi.spyOn(tiles[1]!, 'focus')
    const pick = vi.fn()
    grid.onKey(new KeyboardEvent('keydown', { key: 'End' }), tiles, pick)
    grid.onKey(new KeyboardEvent('keydown', { key: 'Home' }), tiles, pick)
    expect(reveal.mock.calls).toEqual([[1], [0]])
    await Promise.resolve()
    expect(document.activeElement).toBe(tiles[0])
    expect(focusLast).not.toHaveBeenCalled()
  } finally {
    element.remove()
  }
})
