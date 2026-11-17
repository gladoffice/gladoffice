// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The shell's dialogs take the one dialog frame (docs/spec/shell.md, UI consistency).
import { afterEach, expect, it } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import Dialogs from '../../src/components/Dialogs.svelte'
import {
  askBridgeApproval,
  askClose,
  askConfirm,
  askGesture,
  askSaveFormat,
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

it('shell: About, AI settings, Install, App updates and the palette use the shared dialog frame', () => {
  for (const file of [
    'components/AboutDialog.svelte',
    'components/AiDialog.svelte',
    'components/InstallDialog.svelte',
    'components/AppUpdatesDialog.svelte',
  ]) {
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
    'components/SvgAssetsDialog.svelte',
    'components/TemplateShelf.svelte',
  ])
    expect(src(file), file).toMatch(/<dialog[^>]*class="[^"]*\bgladoffice-dialog\b/)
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
  expect(rules(panels, '.ai-dialog')).not.toMatch(/padding:/)
})

it('shell: the static pages carry the frame for their About dialog', () => {
  expect(
    readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), '../../config/site-pages.ts'),
      'utf8',
    ),
  ).toContain('packages/ui/src/dialog-frame.css')
})
