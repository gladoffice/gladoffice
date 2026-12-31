// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The shell's dialogs take the one dialog frame (docs/spec/shell.md, UI consistency).
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import Dialogs from '../../src/components/Dialogs.svelte'
import {
  askBridgeApproval,
  askChangedOnDisk,
  askClose,
  askConfirm,
  askGesture,
  askSaveFormat,
  askText,
  dialogs,
} from '../../src/lib/dialogs.svelte'

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true
}
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false
}

const src = (path: string) =>
  readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../src', path), 'utf8')

let component: ReturnType<typeof mount> | undefined
afterEach(() => {
  if (component) unmount(component)
  component = undefined
  document.body.replaceChildren()
})

/** the declarations of every rule whose selector list is exactly `selector` */
function rules(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return [...css.matchAll(new RegExp(`(?:^|\\}|\\*/)\\s*${escaped}\\s*\\{([^}]*)\\}`, 'g'))]
    .map((match) => match[1])
    .join('\n')
}

it('a save whose AI run is stopped closes the "ready to save" dialog', async () => {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Dialogs, { target })
  const run = new AbortController()
  const save = askGesture('a.pdf', async () => 0, run.signal, 'docs')
  flushSync()
  const dialog = target.querySelector<HTMLDialogElement>('#save-dialog')!
  expect(dialog.open).toBe(true)
  run.abort()
  await expect(save).rejects.toMatchObject({ name: 'AbortError' })
  flushSync()
  expect(dialog.open).toBe(false)
})

it('a question that its caller takes back closes', async () => {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Dialogs, { target })
  const asked = askConfirm({ message: 'Go on in the other window', confirm: 'Open it again' })
  flushSync()
  const dialog = target.querySelector<HTMLDialogElement>('#confirm-dialog')!
  expect(dialog.open).toBe(true)
  dialogs.confirm!.answer(undefined)
  expect(await asked).toBe(false)
  flushSync()
  expect(dialog.open).toBe(false)
})

it('shell: the Close, Save, confirm, bridge and Save as type dialogs use the shared dialog frame', () => {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Dialogs, { target })
  const format = { id: 'a', extensions: ['a'], mimeType: 'application/octet-stream' }
  void askSaveFormat('a', [format], undefined, 'docs').catch(() => {})
  void askGesture('a', async () => 0, undefined, 'image').catch(() => {})
  void askClose('a', 'docs')
  void askConfirm({ title: 'T', message: 'M', confirm: 'OK' })
  void askBridgeApproval('agent', new AbortController().signal)
  flushSync()
  const ids = [
    'close-dialog',
    'save-dialog',
    'confirm-dialog',
    'bridge-dialog',
    'save-format-dialog',
  ]
  for (const id of ids) {
    const dialog = target.querySelector<HTMLDialogElement>(`#${id}`)!
    expect(dialog.classList, id).toContain('gladoffice-dialog')
    const header = dialog.querySelector('.gladoffice-dialog-header')!
    expect(header, id).not.toBeNull()
    expect(header.querySelector('h2.gladoffice-dialog-title'), id).not.toBeNull()
    // the close button is the header's last child, labelled, with the × drawn in CSS
    const close = header.lastElementChild as HTMLButtonElement
    expect(close.classList, id).toContain('gladoffice-dialog-close')
    expect(close.getAttribute('aria-label'), id).toBe('Close')
    expect(close.textContent!.trim(), id).toBe('')
    const actions = dialog.querySelector('.gladoffice-dialog-actions')!
    const buttons = [...actions.querySelectorAll('button')]
    // the primary is last; no other button is one, and none keeps the shell's own button look
    expect(buttons.at(-1)!.classList, id).toContain('gladoffice-dialog-primary')
    expect(actions.querySelectorAll('.gladoffice-dialog-primary'), id).toHaveLength(1)
    expect(actions.querySelector('.primary-button, .quiet-button'), id).toBeNull()
  }
  dialogs.saveFormat?.answer(undefined)
  dialogs.saveReady?.cancel()
  dialogs.close?.answer('cancel')
  dialogs.confirm?.answer(false)
  dialogs.bridge?.answer(false)
})

it('shell: a long confirm message scrolls under the title while the buttons stay in view', () => {
  const svelte = src('components/Dialogs.svelte')
  const css = svelte.slice(svelte.indexOf('<style>'))
  expect(rules(src('dialog.css'), '.shell-dialog')).toMatch(/max-height:\s*calc\(100dvh/)
  expect(rules(css, '#confirm-dialog form:has(.confirm-message)')).toMatch(/display:\s*flex/)
  expect(rules(css, '.confirm-message')).toMatch(/overflow-y:\s*auto/)
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Dialogs, { target })
  void askConfirm({ title: 'Conversion report', message: 'a\nb', confirm: 'OK', alone: true })
  flushSync()
  expect(target.querySelector('#confirm-title')!.textContent).toBe('Conversion report')
  dialogs.confirm?.answer(true)
})

it('shell: a confirm message that opens overflowing is a tab stop, and one that fits is not', () => {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Dialogs, { target })
  flushSync()
  const message = target.querySelector<HTMLElement>('#confirm-message')!
  let scrollHeight = 400
  Object.defineProperty(message, 'clientHeight', { configurable: true, value: 200 })
  Object.defineProperty(message, 'scrollHeight', { configurable: true, get: () => scrollHeight })
  void askConfirm({ title: 'Conversion report', message: 'a\nb', confirm: 'OK', alone: true })
  flushSync()
  expect(message.getAttribute('tabindex')).toBe('0')
  dialogs.confirm?.answer(true)
  flushSync()
  scrollHeight = 200
  void askConfirm({ title: 'Conversion report', message: 'a', confirm: 'OK', alone: true })
  flushSync()
  expect(target.querySelector('#confirm-message')).toBe(message)
  expect(message.hasAttribute('tabindex')).toBe(false)
  dialogs.confirm?.answer(true)
})

it('shell: the question about a file changed on disk answers Replace, Save As or nothing', async () => {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Dialogs, { target })
  flushSync()
  const dialog = target.querySelector<HTMLDialogElement>('#confirm-dialog')!
  const answer = async (value: string) => {
    const asked = askChangedOnDisk('Plan.docx')
    flushSync()
    expect(dialog.querySelector('#confirm-message')!.textContent).toContain('“Plan.docx”')
    const labels = [...dialog.querySelectorAll('.gladoffice-dialog-actions button')].map((button) =>
      button.textContent!.trim(),
    )
    expect(labels).toEqual(['Cancel', 'Replace', 'Save As'])
    dialog.returnValue = value
    dialog.dispatchEvent(new Event('close'))
    return asked
  }
  expect(await answer('other')).toBe('replace')
  expect(await answer('confirm')).toBe('save-as')
  expect(await answer('cancel')).toBeUndefined()
})

it('shell: the save dialog names the file, Save file runs the save and closing it cancels', async () => {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Dialogs, { target })
  const run = vi.fn(async () => 'written')
  const saved = askGesture('Plan.docx', run, undefined, 'docs')
  flushSync()
  const dialog = target.querySelector<HTMLDialogElement>('#save-dialog')!
  expect(dialog.open).toBe(true)
  expect(dialog.querySelector('#save-ready-message')!.textContent).toContain('Plan.docx')
  expect(run).not.toHaveBeenCalled()
  // the click the user gives is the one that starts the save
  dialog.querySelector<HTMLButtonElement>('#continue-save')!.click()
  await expect(saved).resolves.toBe('written')
  expect(run).toHaveBeenCalledOnce()
  flushSync()
  expect(dialog.open).toBe(false)
  expect(dialogs.saveReady).toBeUndefined()
  // a dialog closed without Save file (Escape, Cancel, ×) cancels and never saves
  const other = vi.fn(async () => 'never')
  const canceled = askGesture('Notes.txt', other)
  flushSync()
  expect(dialog.open).toBe(true)
  dialog.close()
  dialog.dispatchEvent(new Event('close'))
  await expect(canceled).rejects.toMatchObject({ name: 'AbortError' })
  expect(other).not.toHaveBeenCalled()
  expect(dialogs.saveReady).toBeUndefined()
})

it('shell: Install, App updates and the palette use the shared dialog frame', () => {
  for (const file of ['components/InstallDialog.svelte', 'components/AppUpdatesDialog.svelte']) {
    const source = src(file)
    expect(source, file).toMatch(/<dialog[^>]*class="[^"]*\bgladoffice-dialog\b/)
    expect(source, file).toMatch(/class="gladoffice-dialog-header"/)
    expect(source, file).toMatch(/<h2[^>]*class="gladoffice-dialog-title"/)
    expect(source, file).toMatch(/class="gladoffice-dialog-close"[^<]*><\/button>/)
    expect(source, file).not.toContain('ai-dialog-heading')
  }
  // the palette and the galleries take the frame's box; a gallery keeps its own size
  for (const file of [
    'components/CommandPalette.svelte',
    'components/LibraryDialog.svelte',
    'components/TemplateShelf.svelte',
  ])
    expect(src(file), file).toMatch(/<dialog[^>]*class="[^"]*\bgladoffice-dialog\b/)
})

it("Enter in a note's field saves the note; the header's close and Cancel cancel it", async () => {
  // docs/spec/git-folder.md, Save with note: Enter must not submit the header's close
  const close = HTMLDialogElement.prototype.close
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement, value?: string) {
    if (value !== undefined) this.returnValue = value
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
  try {
    const target = document.body.appendChild(document.createElement('div'))
    component = mount(Dialogs, { target })
    const typed = askText({ title: 'Save with note', label: 'Note', confirm: 'Save' })
    flushSync()
    const input = target.querySelector<HTMLInputElement>('#confirm-dialog input')!
    input.value = 'Sent to Anna'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await expect(typed).resolves.toBe('Sent to Anna')
    // Cancel (the dialog closed without a value) gives nothing
    const cancelled = askText({ title: 'Save with note', label: 'Note', confirm: 'Save' })
    flushSync()
    target.querySelector<HTMLDialogElement>('#confirm-dialog')!.close('cancel')
    await expect(cancelled).resolves.toBeUndefined()
  } finally {
    HTMLDialogElement.prototype.close = close
  }
})

it("a question without a title, like the browser's confirm, opens on its primary button", () => {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Dialogs, { target })
  const dialog = target.querySelector<HTMLDialogElement>('#confirm-dialog')!
  const primary = dialog.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!
  const focus = vi.spyOn(primary, 'focus')
  void askConfirm({ title: 'Close', message: 'M', confirm: 'Close anyway' })
  flushSync()
  expect(document.activeElement).not.toBe(primary)
  // it replaces the titled question while the dialog stays open
  void askConfirm({ message: 'A newer copy', confirm: 'Restore' })
  flushSync()
  expect(document.activeElement).toBe(primary)
  expect(focus).toHaveBeenCalledWith({ focusVisible: false })
  dialogs.confirm?.answer(false)
})

it("an editor's message focuses its OK without a focus ring", () => {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Dialogs, { target })
  const primary = target.querySelector<HTMLButtonElement>(
    '#confirm-dialog .gladoffice-dialog-primary',
  )!
  const focus = vi.spyOn(primary, 'focus')
  void askConfirm({ title: 'Conversion report', message: 'M', confirm: 'OK', alone: true })
  flushSync()
  expect(document.activeElement).toBe(primary)
  expect(focus).toHaveBeenCalledWith({ focusVisible: false })
  dialogs.confirm?.answer(false)
})

it('shell: the shell dialog CSS carries no rule that fights the frame', () => {
  const dialog = src('dialog.css')
  const shell = rules(dialog, '.shell-dialog')
  expect(shell).toContain('max-width')
  for (const property of ['border', 'border-radius', 'box-shadow', 'padding', 'background'])
    expect(shell, property).not.toMatch(new RegExp(`(^|\\s|;)${property}:`))
  expect(dialog).not.toMatch(/\.shell-dialog::backdrop/)
  expect(dialog).not.toMatch(/\.shell-dialog h2 \{[^}]*font-size/)
  expect(dialog).not.toContain('.ai-dialog-heading')
  // a kind's dialog turns its colour into the frame's accent and the label colour
  expect(rules(dialog, '.kind-dialog')).toContain('--on-accent: var(--file-on, var(--surface));')
  const panels = src('panels.css')
  expect(panels).not.toMatch(/(^|\s)\.dialog-actions\b/m)
  expect(panels).not.toContain('.ai-dialog-heading')
  expect(panels).not.toMatch(/\.install-dialog h2 \{/)
})
