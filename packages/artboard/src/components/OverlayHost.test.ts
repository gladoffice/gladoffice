// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A toast's action button (docs/spec/editors.md, Check spelling and Translate slide).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import OverlayHost from './OverlayHost.svelte'
import { choiceDialog, finishDialog, overlays, toast } from './overlays.svelte'
import { chooseAndApply } from './panels/templates'
import { editor } from '../store/editorStore.svelte'
import type { DocKind, Template } from '../types'
import { createDocument, createPage, createText } from '../utils/factory'
import { clearToast } from '../../dev/src/toasts'

const apps: ReturnType<typeof mount>[] = []
afterEach(() => {
  for (const app of apps.splice(0)) void unmount(app)
  clearToast()
  overlays.dialog = null
  vi.restoreAllMocks()
})

it("a toast's action button runs its action and closes the toast", async () => {
  apps.push(mount(OverlayHost, { target: document.body }))
  const onClick = vi.fn()
  toast('Slide translated.', { action: { label: 'Undo', onClick } })
  const button = await vi.waitFor(() => {
    const found = document.querySelector<HTMLButtonElement>('[role="status"] button')
    if (!found) throw new Error('no toast yet')
    return found
  })
  button.click()
  flushSync()
  expect(onClick).toHaveBeenCalledTimes(1)
  // the toast fades out
  expect(document.querySelector('.app-toast')?.classList.contains('show')).toBe(false)
})

it('a destructive choice that is not the default shows the danger colour without a fill', async () => {
  apps.push(mount(OverlayHost, { target: document.body }))
  void choiceDialog({
    title: 'Use this template',
    choices: [
      { id: 'page', label: 'Replace the current page', primary: true },
      { id: 'design', label: 'Replace the whole design', danger: true },
    ],
  })
  flushSync()
  const button = [...document.querySelectorAll('button')].find((b) =>
    b.textContent?.includes('Replace the whole design'),
  )!
  // outlined in the danger colour (.choice.danger:not(.primary)), not filled
  expect(button.classList.contains('danger')).toBe(true)
  expect(button.classList.contains('primary')).toBe(false)

  // every destructive template choice looks like Design's "Replace the whole design" (docs/spec/template-semantics.md,
  // The choice in Design and Website & App): Design, Website & App and Slides
  const style = (b: HTMLButtonElement) =>
    b.className
      .split(/\s+/)
      .filter((c) => c)
      .sort()
  finishDialog(null)
  let designStyle: string[] | undefined
  const cases: [DocKind, string, string][] = [
    ['design', 'poster', 'Replace the whole design'],
    ['design', 'website', 'Replace the whole design'],
    ['site', 'website', 'Replace the whole design'],
    ['app', 'mobile-app', 'Replace the whole design'],
    ['deck', 'presentation', 'Use the template’s sample content'],
  ]
  for (const [kind, category, label] of cases) {
    const doc = { ...createDocument({ width: 1080, height: 1080 }), kind }
    doc.pages[0]!.elements = [createText({ text: 'My title', placeholder: 'title' })]
    editor.loadDoc(doc)
    const template: Template = {
      id: category,
      name: category,
      category,
      tags: [],
      width: 1080,
      height: 1080,
      palette: [],
      pages: [{ ...createPage(), elements: [createText({ role: 'title', text: 'Sample' })] }],
    }
    const applying = chooseAndApply(template)
    flushSync()
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')]
    const danger = buttons.filter(
      (b) => b.classList.contains('danger') && !b.classList.contains('primary'),
    )
    expect(
      danger.map((b) => b.firstChild?.textContent?.trim()),
      `${kind} ${category}`,
    ).toEqual([label])
    designStyle ??= style(danger[0]!)
    expect(style(danger[0]!)).toEqual(designStyle)
    if (kind === 'deck') {
      const every = buttons.find((b) => b.textContent?.includes('Apply to every slide'))!
      expect(every.classList.contains('primary')).toBe(true)
      expect(every.classList.contains('danger')).toBe(false)
    }
    finishDialog(null)
    await applying
  }
})

it('a choice dialog is a native modal dialog, so it opens above an artboard modal and takes the input', () => {
  const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal')
  apps.push(mount(OverlayHost, { target: document.body }))
  void choiceDialog({ title: 'Export', choices: [{ id: 'cancel', label: 'Cancel' }] })
  flushSync()
  const dialog = document.querySelector<HTMLDialogElement>('[role="alertdialog"]')!
  expect(dialog.tagName).toBe('DIALOG')
  expect(showModal).toHaveBeenCalledTimes(1)
  // Escape arrives as the dialog's cancel event
  const escape = new Event('cancel', { cancelable: true })
  dialog.dispatchEvent(escape)
  expect(escape.defaultPrevented).toBe(true)
  flushSync()
  expect(overlays.dialog).toBeNull()
})

it('a toast shows in the top layer, so it stays visible over an artboard modal', async () => {
  const showPopover = vi.spyOn(HTMLElement.prototype, 'showPopover')
  apps.push(mount(OverlayHost, { target: document.body }))
  toast('Exported')
  const status = await vi.waitFor(() => {
    const found = document.querySelector<HTMLElement>('[role="status"]')
    if (!found) throw new Error('no toast yet')
    return found
  })
  expect(status.getAttribute('popover')).toBe('manual')
  expect(showPopover).toHaveBeenCalledTimes(1)
})

it('the choice dialog wraps Tab at its first and last choice, so it never leaves the editor frame', () => {
  apps.push(mount(OverlayHost, { target: document.body }))
  void choiceDialog({
    title: 'Keep fonts',
    choices: [
      { id: 'a', label: 'First', primary: true },
      { id: 'b', label: 'Last' },
    ],
  })
  flushSync()
  const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!
  const buttons = [...dialog.querySelectorAll<HTMLButtonElement>('button')]
  const [first, last] = [buttons[0]!, buttons.at(-1)!]
  last.focus()
  const forward = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
  last.dispatchEvent(forward)
  expect(forward.defaultPrevented).toBe(true)
  expect(document.activeElement).toBe(first)
  finishDialog(null)
})

it("a video's template dialog stacks Language, Replace and New file", async () => {
  apps.push(mount(OverlayHost, { target: document.body }))
  const video = { ...createDocument({ width: 1080, height: 1080 }), kind: 'video' as DocKind }
  video.pages[0]!.elements = [createText({ text: 'My reel' })]
  editor.loadDoc(video)
  const template: Template = {
    id: 'reel',
    name: 'reel',
    category: 'video',
    tags: [],
    width: 1080,
    height: 1080,
    palette: [],
    pages: [{ ...createPage(), elements: [createText({ role: 'title', text: 'Sample' })] }],
  }
  const languages = { meta: { lang: 'en', tr: ['fr'] }, load: async () => template }
  const applying = chooseAndApply(template, languages, () => {})
  flushSync()
  const choices = document.querySelector<HTMLElement>('[role="alertdialog"] .choices')!
  // top to bottom: the Language list, the replace choice outlined in red, New file; no divider
  expect(choices.classList.contains('stacked')).toBe(true)
  expect(choices.querySelector('.separator')).toBeNull()
  const parts = [...choices.children].map((node) =>
    node.matches('[data-dialog-picker]') ? 'picker' : node.firstChild?.textContent?.trim(),
  )
  expect(parts).toEqual(['picker', 'Replace the whole design', 'New file', 'Cancel'])
  const [replace, newFile] = [...choices.querySelectorAll<HTMLButtonElement>('button.choice')]
  expect(replace!.classList.contains('danger')).toBe(true)
  expect(replace!.classList.contains('primary')).toBe(false)
  expect(replace!.classList.contains('stacked')).toBe(true)
  expect(newFile!.classList.contains('danger')).toBe(false)
  // nothing destructive is the default: Enter does not replace the video
  expect(choices.querySelector('[data-primary]')).toBeNull()
  expect(document.activeElement).not.toBe(replace)
  finishDialog(null)
  await applying
})
