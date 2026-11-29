// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { ListboxGrid } from '../src/svelte/listbox-grid.svelte'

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
