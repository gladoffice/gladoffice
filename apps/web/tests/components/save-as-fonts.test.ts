// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Save As › Embed fonts (docs/spec/font-embedding.md, 2): the row shows only for a format
// that embeds fonts, and the choice goes to the save only when the user saves.
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import type { SaveFormat } from '@gladoffice/platform'
import type { FontEmbedState } from '@gladoffice/platform/font-embed'
import Dialogs from '../../src/components/Dialogs.svelte'
import { askSaveFormat, dialogs } from '../../src/lib/dialogs.svelte'
import { needsSaveFormatChoice } from '../../src/save-intent'
// the dialog loads the list on first use: loaded here, its waits never race the transform
import '@gladoffice/fonts/FontEmbedList.svelte'

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true
}
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false
}

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  dialogs.saveFormat?.answer(undefined)
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
})

const formats: SaveFormat[] = [
  { id: 'docx', extensions: ['docx'], mimeType: 'application/docx', fonts: true },
  { id: 'md', extensions: ['md'], mimeType: 'text/markdown' },
]
const state: FontEmbedState = {
  rows: [
    {
      family: 'Lora',
      status: 'hosted',
      selectable: true,
      checked: true,
      star: false,
      styles: ['regular'],
    },
  ],
  setting: { embed: false, scope: 'characters', families: null },
}

/** what the form's Save or Cancel button does in a browser: close with its value */
function answer(target: HTMLElement, value: 'save' | 'cancel'): void {
  const dialog = target.querySelector<HTMLDialogElement>('#save-format-dialog')!
  dialog.returnValue = value
  dialog.close()
  dialog.dispatchEvent(new Event('close'))
  flushSync()
}

function pick(target: HTMLElement, id: string): void {
  target.querySelector<HTMLButtonElement>('#save-format-dialog .menu-select > button')!.click()
  flushSync()
  target
    .querySelector<HTMLButtonElement>(`#save-format-dialog [role="option"][data-value="${id}"]`)!
    .click()
  flushSync()
}

it('Save As shows the Embed fonts row only for formats that embed fonts', async () => {
  // a single format that embeds fonts still asks; one without, or an AI's save, does not
  expect(needsSaveFormatChoice(true, [formats[0]!])).toBe(true)
  expect(needsSaveFormatChoice(true, [formats[1]!])).toBe(false)
  expect(needsSaveFormatChoice(true, [formats[0]!], true)).toBe(false)
  expect(needsSaveFormatChoice(false, [formats[0]!])).toBe(false)

  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Dialogs, { target })
  const read = vi.fn(async () => state)
  const choose = vi.fn()
  const chosen = askSaveFormat('a.docx', formats, formats[1], 'docs', { state: read, choose })
  flushSync()
  const row = () => target.querySelector('#save-format-dialog .save-format-fonts')
  // Markdown embeds nothing: no row, and the editor is not asked
  expect(row()).toBeNull()
  expect(read).not.toHaveBeenCalled()
  pick(target, 'docx')
  await vi.waitFor(() => expect(row()?.querySelector('.font-embed-switch input')).toBeTruthy())
  expect(read).toHaveBeenCalledOnce()
  const embed = row()!.querySelector<HTMLInputElement>('.font-embed-switch input')!
  expect(embed.checked).toBe(false)
  embed.click()
  flushSync()
  expect(row()!.querySelector('.font-embed-row[data-family="Lora"]')).not.toBeNull()
  expect(row()!.textContent).toContain('How much of each font')
  expect(row()!.textContent).toContain('Used slices')
  row()!.querySelector<HTMLInputElement>('.font-scope input[value="slices"]')!.click()
  flushSync()
  // back to Markdown and again: the list is read once and the change is kept
  pick(target, 'md')
  expect(row()).toBeNull()
  pick(target, 'docx')
  await vi.waitFor(() => expect(row()?.querySelector('.font-embed-row')).toBeTruthy())
  expect(read).toHaveBeenCalledOnce()
  answer(target, 'save')
  expect(await chosen).toEqual(formats[0])
  expect(choose).toHaveBeenCalledExactlyOnceWith({ embed: true, scope: 'slices', families: null })
})

it('a format without fonts, a cancelled dialog or an untouched row chooses nothing', async () => {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Dialogs, { target })
  const choose = vi.fn()
  const fonts = { state: async () => state, choose }
  // changed, then saved in a format without fonts
  const first = askSaveFormat('a.docx', formats, formats[0], 'docs', fonts)
  flushSync()
  await vi.waitFor(() =>
    expect(target.querySelector('.save-format-fonts .font-embed-switch input')).toBeTruthy(),
  )
  target.querySelector<HTMLInputElement>('.save-format-fonts .font-embed-switch input')!.click()
  flushSync()
  pick(target, 'md')
  answer(target, 'save')
  expect(await first).toEqual(formats[1])
  // changed, then cancelled
  const second = askSaveFormat('a.docx', formats, formats[0], 'docs', fonts)
  flushSync()
  await vi.waitFor(() =>
    expect(target.querySelector('.save-format-fonts .font-embed-switch input')).toBeTruthy(),
  )
  target.querySelector<HTMLInputElement>('.save-format-fonts .font-embed-switch input')!.click()
  flushSync()
  answer(target, 'cancel')
  await expect(second).rejects.toThrow('Save canceled')
  // untouched
  const third = askSaveFormat('a.docx', formats, formats[0], 'docs', fonts)
  flushSync()
  answer(target, 'save')
  expect(await third).toEqual(formats[0])
  expect(choose).not.toHaveBeenCalled()
})

it('the row has its place before its list has loaded, so Save does not move', async () => {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Dialogs, { target })
  void askSaveFormat('a.docx', formats, formats[0], 'docs', {
    state: async () => state,
    choose: vi.fn(),
  }).catch(() => {})
  flushSync()
  const row = target.querySelector('.save-format-fonts')
  expect(row?.childElementCount).toBe(0)
  await vi.waitFor(() => expect(row?.querySelector('.font-embed-switch input')).toBeTruthy())
})

it('an editor without a font list leaves the row out', async () => {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Dialogs, { target })
  const read = vi.fn(async () => undefined)
  void askSaveFormat('a.glad', [formats[0]!], undefined, 'design', {
    state: read,
    choose: vi.fn(),
  }).catch(() => {})
  flushSync()
  await vi.waitFor(() => expect(read).toHaveBeenCalled())
  await new Promise((resolve) => setTimeout(resolve, 0))
  flushSync()
  expect(target.querySelector('.save-format-fonts')).toBeNull()
})
