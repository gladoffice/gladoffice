// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { IDocClipboardService } from '@univerjs/docs-ui'
import { ISheetClipboardService } from '@univerjs/sheets-ui'
import { describe, expect, it } from 'vitest'

import { installPastePrivacy } from '../src/renderer/paste-privacy'
import type { UniverRuntime } from '../src/renderer/univer-state'

const REMOTE = '<p>Before <img src="https://example.com/img.png" alt="remote picture"> after</p>'

function harness() {
  const seen: { grid: unknown[][]; cell: unknown[][] } = { grid: [], cell: [] }
  const grid = {
    _pasteExternal(...args: unknown[]) {
      seen.grid.push(args)
      return Promise.resolve(true)
    },
  }
  const cell = {
    _genDocDataFromHtmlAndText(...args: unknown[]) {
      seen.cell.push(args)
      return { body: { dataStream: '\r\n' } }
    },
  }
  const services = new Map<unknown, unknown>([
    [ISheetClipboardService, grid],
    [IDocClipboardService, cell],
  ])
  const runtime = {
    univer: { __getInjector: () => ({ get: (token: unknown) => services.get(token) }) },
  } as unknown as UniverRuntime
  return { runtime, grid, cell, seen }
}

describe('paste privacy', () => {
  it('the grid paste turns remote pictures into links', async () => {
    const { runtime, grid, seen } = harness()
    installPastePrivacy(runtime)
    await grid._pasteExternal(REMOTE, 'default')
    const [html, pasteType] = seen.grid[0]!
    expect(html).toContain('<a href="https://example.com/img.png">remote picture</a>')
    expect(html).not.toContain('<img')
    expect(pasteType).toBe('default')
  })

  it("a cell editor's paste turns remote pictures into links, as the grid paste does", () => {
    const { runtime, cell, seen } = harness()
    installPastePrivacy(runtime)
    cell._genDocDataFromHtmlAndText(REMOTE, '', 'unit', undefined)
    const [html, ...rest] = seen.cell[0]!
    expect(html).toContain('<a href="https://example.com/img.png">remote picture</a>')
    expect(html).not.toContain('<img')
    expect(rest).toEqual(['', 'unit', undefined])
  })

  it('leaves plain text pastes and the services as they were after dispose', () => {
    const { runtime, grid, cell, seen } = harness()
    const before = [grid._pasteExternal, cell._genDocDataFromHtmlAndText]
    const installed = installPastePrivacy(runtime)
    cell._genDocDataFromHtmlAndText('', 'text', 'unit', undefined)
    expect(seen.cell[0]).toEqual(['', 'text', 'unit', undefined])
    installed.dispose()
    expect([grid._pasteExternal, cell._genDocDataFromHtmlAndText]).toEqual(before)
  })
})
