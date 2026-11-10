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

const apps: ReturnType<typeof mount>[] = []
afterEach(() => {
  for (const app of apps.splice(0)) void unmount(app)
  overlays.toast = null
})

it("a toast's action button runs its action and closes the toast", () => {
  apps.push(mount(OverlayHost, { target: document.body }))
  const onClick = vi.fn()
  toast('Slide translated.', { action: { label: 'Undo', onClick } })
  flushSync()
  const button = document.querySelector<HTMLButtonElement>('[role="status"] button')!
  button.click()
  flushSync()
  expect(onClick).toHaveBeenCalledTimes(1)
  expect(overlays.toast).toBeNull()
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
  expect(button.className).toContain('text-danger')
  expect(button.className).toContain('border-danger')
  expect(button.className).not.toContain('bg-danger-strong')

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
    const danger = buttons.filter((b) => b.className.includes('text-danger'))
    expect(
      danger.map((b) => b.firstChild?.textContent?.trim()),
      `${kind} ${category}`,
    ).toEqual([label])
    designStyle ??= style(danger[0]!)
    expect(style(danger[0]!)).toEqual(designStyle)
    if (kind === 'deck') {
      const every = buttons.find((b) => b.textContent?.includes('Apply to every slide'))!
      expect(every.className).toContain('bg-brand-600')
    }
    finishDialog(null)
    await applying
  }
})
