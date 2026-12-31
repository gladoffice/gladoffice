// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Pictures go into cells and out of them (docs/spec/editors/spreadsheet.md, Drawings in cells).
import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { placeInCell, placeOverCells } from '../src/renderer/cell-picture-actions'
import { ImageVisual } from '../src/renderer/WorkbookVisuals'
import { holdsCellPictures, loadWorkbookVisuals } from '../src/renderer/visuals-loader'
import { trickyBook } from './helpers/formula-book'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { perform } from './helpers/perform-edit'

const RED =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='

beforeAll(async () => void (await loadWorkbookVisuals()))
afterEach(closeWorkbooks)

async function opened(bytes = trickyBook({}), name?: string) {
  const b = await liveWorkbook(bytes, name)
  const { cellImagesNow } = await loadWorkbookVisuals()
  const sheetId = b.sheet('Ledger').getSheetId()
  return {
    ...b,
    sheetId,
    place: (row: number, column: number, remove?: () => boolean) =>
      placeInCell(b.runtime, b.state(), { sheetId, row, column }, RED, remove),
    pictures: () => cellImagesNow(b.state(), sheetId).map(({ row, column }) => [row, column]),
  }
}

describe('a picture placed in a cell', () => {
  it('replaces its content, goes with the cell, and is saved in it', async () => {
    const b = await opened()
    expect(b.place(1, 1)).toBe(true)
    await b.settle()
    expect(b.pictures()).toEqual([[1, 1]])
    expect(b.sheet('Ledger').getRange('B2').getCellData()?.v ?? null).toBe(null)
    b.sheet('Ledger').insertRows(0, 2)
    expect(b.pictures()).toEqual([[3, 1]])
    const area = { startRow: 3, endRow: 3, startColumn: 1, endColumn: 1 }
    expect(holdsCellPictures(b.state(), b.sheetId, area)).toBe(true)
    const again = await opened(await b.save(), 'again.xlsx')
    expect(again.pictures()).toEqual([[3, 1]])
  }, 60_000)

  it('is one step with the picture that floated, and Undo gives the content back', async () => {
    const b = await opened()
    const remove = vi.fn(() => true)
    b.place(1, 1, remove)
    expect(remove).toHaveBeenCalledOnce()
    await b.run('univer.command.undo')
    await b.settle()
    expect(b.pictures()).toEqual([])
    expect(b.cell('Ledger', 'B2')).toBe(400)
    await b.run('univer.command.redo')
    expect(b.pictures()).toEqual([[1, 1]])
    // one that cannot go leaves the cell alone
    expect(b.place(2, 1, () => false)).toBe(false)
    expect(b.pictures()).toEqual([[1, 1]])
  }, 60_000)

  it('ends with another content and keeps to a change of format', async () => {
    const b = await opened()
    b.place(1, 1)
    b.sheet('Ledger').getRange('B2').setBackground('#ff0000')
    expect(b.pictures()).toEqual([[1, 1]])
    await perform(b, { kind: 'type', sheet: 'Ledger', row: 1, column: 1, text: '5' })
    expect(b.pictures()).toEqual([])
    expect(b.sheet('Ledger').getRange('B2').getCellData()?.custom?.picture).toBeUndefined()
  }, 60_000)

  it('comes from the menu of a picture that floats', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const root = createRoot(host)
    const onPlaceInCell = vi.fn()
    const visual = { id: 'v', sheetId: 's', kind: 'image', mediaDataUrl: RED } as never
    const view = createElement(ImageVisual, {
      file: {} as never,
      visual,
      onRemoveBackground: () => {},
      onPlaceInCell,
    })
    flushSync(() => root.render(view))
    const press = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    flushSync(() => void host.querySelector('img')!.dispatchEvent(press))
    const item = [...document.querySelectorAll('button')].find(
      ({ textContent }) => textContent === 'Place in Cell',
    )!
    flushSync(() => item.click())
    expect(onPlaceInCell).toHaveBeenCalledWith(RED)
    root.unmount()
    host.remove()
  })

  it('goes out over the cells, also one of the file', async () => {
    const first = await opened()
    first.place(1, 1)
    const b = await opened(await first.save(), 'again.xlsx')
    const insert = vi.fn()
    const float = vi.fn(async () => insert)
    const cell = { sheetId: b.sheetId, row: 1, column: 1 }
    expect(await placeOverCells(b.runtime, b.state(), cell, float)).toBe(true)
    expect(float).toHaveBeenCalledWith(expect.objectContaining(cell), RED)
    expect(insert).toHaveBeenCalledOnce()
    expect(b.pictures()).toEqual([])
    expect(await placeOverCells(b.runtime, b.state(), cell, float)).toBe(false)
    const again = await opened(await b.save(), 'third.xlsx')
    expect(again.pictures()).toEqual([])
  }, 60_000)
})
