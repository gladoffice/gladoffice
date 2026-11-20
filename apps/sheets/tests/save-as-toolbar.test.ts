// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import Chrome from '../src/chrome/Chrome.svelte'
import { click, mountChromePart, type Mounted } from './chrome-harness'

// The controller: App.tsx and the chrome actions it builds (src/renderer/app/).
const appSrc = ['../src/renderer/App.tsx', '../src/renderer/app/chrome-actions.ts']
  .map((file) => readFileSync(join(__dirname, file), 'utf8'))
  .join('\n')

let mounted: Mounted | null = null
afterEach(() => {
  mounted?.destroy()
  mounted = null
  document.body.innerHTML = ''
})

function fileMenuItem(name: RegExp): HTMLButtonElement {
  click(document.querySelector('.gladoffice-file-menu-trigger')!)
  return [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((item) =>
    name.test(item.textContent ?? ''),
  )!
}

describe('Save As command', () => {
  // Browser edition: Save As sits in the shared File menu beside Open and Save;
  // Save keeps its quick-access button.
  it('is offered by the File menu with its own enabled state', () => {
    const calls: string[] = []
    mounted = mountChromePart(
      Chrome,
      {},
      {
        snapshot: { canSave: false, canSaveAs: true },
        actions: { saveAs: () => void calls.push('save-as'), save: () => void calls.push('save') },
      },
    )
    const saveAs = fileMenuItem(/^Save As/)
    expect(saveAs.disabled).toBe(false)
    click(saveAs)
    expect(calls).toEqual(['save-as'])
    expect(fileMenuItem(/^Save(?! As)/).disabled).toBe(true)
    const quick = [...document.querySelectorAll('.gladoffice-quick-access-button')].map((b) =>
      b.getAttribute('aria-label'),
    )
    // quick access ends with Search commands (docs/spec/command-search.md, The button)
    expect(quick).toEqual(['Save', 'Undo', 'Redo', 'Search commands'])
  })

  it('is disabled without a file-backed session', () => {
    mounted = mountChromePart(Chrome, {}, { snapshot: { canSaveAs: false } })
    expect(fileMenuItem(/^Save As/).disabled).toBe(true)
  })

  it('is available for clean file-backed workbooks and invokes save-as mode', () => {
    expect(appSrc).toContain('canSaveAs: workbookFile !== null')
    expect(appSrc).toContain("saveAs: () => void handleSave('save-as')")
  })
})

describe('Sheets header', () => {
  // The shell owns saving and the recovery copy, as in Docs; a quiet editor-side
  // save used to re-mark the tab unsaved every 30 seconds.
  it('the Sheets header has no AutoSave pill', () => {
    mounted = mountChromePart(Chrome, {})
    const header = document.querySelector('.excel-header')!
    expect(header.querySelector('.autosave-toggle, input[type="checkbox"]')).toBeNull()
    expect(appSrc).not.toMatch(/setInterval\([^)]*30_000/)
  })
})
