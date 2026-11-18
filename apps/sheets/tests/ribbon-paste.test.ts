// SPDX-License-Identifier: Apache-2.0
// Home › Paste and Paste Special: each ribbon command runs Univer's own clipboard command
// for that variant (sheets-ui; it needs the rendered grid and the clipboard, so the pasted
// result is checked in e2e/web/sheets-paste.nightly.spec.ts).
import { afterEach, describe, expect, it } from 'vitest'
import { CommandType, ICommandService } from '@univerjs/core'
import { handleRibbonCommand } from '../src/renderer/ribbon-actions'
import { parityWorkbook } from './parity-workbook'

const books: ReturnType<typeof parityWorkbook>[] = []
afterEach(() => {
  books.splice(0).forEach((book) => book.dispose())
})

const CLIPBOARD_COMMANDS = {
  copy: 'univer.command.copy',
  cut: 'univer.command.cut',
  paste: 'univer.command.paste',
  'paste-special:value': 'sheet.command.paste-value',
  'paste-special:formula': 'sheet.command.paste-formula',
  'paste-special:format': 'sheet.command.paste-format',
  'paste-special:col-width': 'sheet.command.paste-col-width',
  'paste-special:besides-border': 'sheet.command.paste-besides-border',
} as const

describe('Paste and Paste Special run their Univer clipboard command', () => {
  it.each(Object.entries(CLIPBOARD_COMMANDS))('ribbon %s runs %s', async (command, univerId) => {
    const b = parityWorkbook()
    books.push(b)
    const ran: string[] = []
    const commands = b.univer.__getInjector().get(ICommandService)
    for (const id of new Set(Object.values(CLIPBOARD_COMMANDS)))
      commands.registerCommand({
        id,
        type: CommandType.COMMAND,
        handler: () => {
          ran.push(id)
          return true
        },
      })
    handleRibbonCommand(b.ribbon, command)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(ran).toEqual([univerId])
  })
})

describe('ribbon Paste passes the paste type', () => {
  // Univer's permission check reads `params.value` before any paste runs; a paste sent
  // without params throws there and pastes nothing (the nightly ribbon Paste E2E).
  it('ribbon paste sends the default paste type', async () => {
    const b = parityWorkbook()
    books.push(b)
    const sent: unknown[] = []
    b.univer
      .__getInjector()
      .get(ICommandService)
      .registerCommand({
        id: 'univer.command.paste',
        type: CommandType.COMMAND,
        handler: (_, params) => {
          sent.push(params)
          return true
        },
      })
    handleRibbonCommand(b.ribbon, 'paste')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(sent).toEqual([{ value: 'default-paste' }])
  })
})
