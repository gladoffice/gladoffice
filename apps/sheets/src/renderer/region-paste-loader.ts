// SPDX-License-Identifier: Apache-2.0
// A paste from outside waits for its reader (region-paste.ts), which stays out of Sheets' first
// open (docs/spec/editors/spreadsheet.md, First open). Without the reader nothing is pasted:
// Univer alone would read the numbers as en-US.
import { ISheetClipboardService } from '@univerjs/sheets-ui'
import type { UniverRuntime } from './univer-state'

type Paste = (...args: unknown[]) => Promise<boolean>

export function provideRegionPaste(
  runtime: UniverRuntime,
  date1904: () => boolean,
  setMessage: (message: string) => void,
): void {
  const clipboard = runtime.univer.__getInjector().get(ISheetClipboardService)
  const target = clipboard as unknown as Record<string, Paste>
  let load: Promise<(text: string) => string | undefined> | undefined
  for (const name of ['_pasteExternal', '_pastePlainText']) {
    const paste = target[name]!
    target[name] = async function (this: unknown, ...args) {
      let quoted: string | undefined
      try {
        load ??= import('./region-paste').then(({ installRegionPaste, quotedTable }) => {
          installRegionPaste(runtime, date1904)
          return quotedTable
        })
        const quotedTable = await load
        if (name === '_pastePlainText') quoted = quotedTable(args[0] as string)
      } catch (error) {
        load = undefined
        setMessage(error instanceof Error ? error.message : String(error))
        return false
      }
      return quoted ? target._pasteHTML!(quoted, args[1]) : paste.apply(this, args)
    }
  }
}
