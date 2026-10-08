// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: Save As lives in the shared File menu.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const here = dirname(fileURLToPath(import.meta.url))
const read = (rel: string) => readFileSync(join(here, '..', rel), 'utf8')

const appSrc = read('src/renderer/App.tsx')
const shellSrc = read('src/renderer/ExcelShell.tsx')

describe('Save As command', () => {
  // Browser edition: Save As moved from a quick-access button into the shared
  // File menu, beside Open and Save; Save keeps its quick-access button.
  it('is offered by the File menu with its own enabled state', () => {
    expect(shellSrc).toMatch(
      /<FileMenu[\s\S]*?canSave=\{canSave\}[\s\S]*?canSaveAs=\{canSaveAs\}[\s\S]*?onSaveAs=\{onSaveAs\}/,
    )
    expect(shellSrc).toMatch(/<SaveIcon \/>/)
    expect(shellSrc).not.toMatch(/<SaveAsIcon \/>/)
  })

  it('is available for clean file-backed workbooks and invokes save-as mode', () => {
    expect(appSrc).toContain('canSaveAs={workbookFile !== null}')
    expect(appSrc).toContain("onSaveAs={() => void handleSave('save-as')}")
  })
})
