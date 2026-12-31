// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Copy prompt (docs/spec/ai-copy-prompt.md, 5): the artboard's controls that call a provider
// themselves hand an action-specific request to the dock when the provider is copy prompt.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { editor } from './store/editorStore.svelte'
import { createDocument, createPage, createText } from './utils/factory'
import { annotate } from '@gladoffice/annotate/state'
import { ui } from './components/uiState.svelte'
import { reviewPrompt } from './slides/review'
import { SEMANTIC_RULES, semanticCodePrompt } from './export/semantic'

const config = vi.hoisted(() => ({
  askAi: vi.fn(async () => '[]'),
  askAgent: vi.fn(),
  onOpenCode: vi.fn(),
  saveExport: vi.fn(),
}))
vi.mock('./components/config', () => ({ getEditorConfig: () => config }))

const { default: SlideReview } = await import('./components/toolbar/SlideReview.svelte')
const { default: ExportDialog } = await import('./components/dialogs/ExportDialog.svelte')

function deck() {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  const second = createPage('#ffffff')
  second.id = 'slide-two'
  second.elements = [createText({ id: 'title', text: 'Teh title' })]
  editor.loadDoc({ ...doc, pages: [doc.pages[0]!, second] })
  editor.pageIndex = 1
}

beforeEach(() => {
  vi.clearAllMocks()
  annotate.setApp(true)
  document.documentElement.dataset.gladofficeAiDirect = 'prompt'
})
afterEach(() => {
  annotate.setApp(false)
  delete document.documentElement.dataset.gladofficeAiDirect
  ui.dialog = null
  document.body.replaceChildren()
})

it('check spelling asks for fixes on the current slide and a list of changes', () => {
  deck()
  const prompt = reviewPrompt({ kind: 'spelling' })
  expect(prompt).toContain('slide 2 of this presentation')
  expect(prompt).toContain('page id "slide-two"')
  expect(prompt).toContain('Fix spelling mistakes, typos and clear grammar mistakes only.')
  expect(prompt).toContain('live_tab_execute')
  expect(prompt).toContain('before → after')
  // the AI tool reads the slide itself
  expect(prompt).not.toContain('Teh title')
})

it('translate slide asks for the chosen language in place', () => {
  deck()
  const prompt = reviewPrompt({ kind: 'translate', lang: 'ja' })
  expect(prompt).toContain('into Japanese (ja)')
  expect(prompt).toContain('slide 2 of this presentation')
  expect(prompt).toContain('A paragraph already in that language stays as it is.')
  expect(prompt).toContain('live_tab_execute')
  expect(prompt).not.toContain('spelling')
})

it('generate semantic code asks for one HTML file opened with live_file_open', () => {
  const prompt = semanticCodePrompt('app', 'Garden club')
  expect(prompt).toContain('this app design')
  expect(prompt).toContain('live_tab_inspect')
  expect(prompt).toContain(SEMANTIC_RULES)
  expect(prompt).toContain('"Garden club.html"')
  expect(prompt).toContain('live_file_open')
  expect(prompt).toContain("never the design's own file")
})

it('each request fits an editor instruction', () => {
  deck()
  const longest = [
    reviewPrompt({ kind: 'spelling' }),
    reviewPrompt({ kind: 'translate', lang: 'zh-TW' }),
    semanticCodePrompt('site', 'x'.repeat(255)),
  ]
  for (const prompt of longest) expect(prompt.length).toBeLessThanOrEqual(4096)
})

it('with copy prompt, check spelling hands its request to the dock and asks no provider', async () => {
  deck()
  render(SlideReview)
  await fireEvent.click(document.querySelector('[data-slide-review]')!)
  flushSync()
  await fireEvent.click(document.querySelector('[data-check-spelling]')!)
  await tick()
  expect(config.askAgent).toHaveBeenCalledExactlyOnceWith(reviewPrompt({ kind: 'spelling' }))
  expect(config.askAi).not.toHaveBeenCalled()
  // with an API provider the same control asks the provider itself
  document.documentElement.dataset.gladofficeAiDirect = 'on'
  await fireEvent.click(document.querySelector('[data-slide-review]')!)
  flushSync()
  await fireEvent.click(document.querySelector('[data-translate-slide="fr"]')!)
  await vi.waitFor(() => expect(config.askAi).toHaveBeenCalledOnce())
  expect(config.askAgent).toHaveBeenCalledOnce()
})

it('with copy prompt, generate semantic code hands its request to the dock and closes the dialog', async () => {
  const doc = { ...createDocument({ width: 1440, height: 1024 }), kind: 'site' as const }
  editor.loadDoc({ ...doc, name: 'Garden club' })
  render(ExportDialog)
  ui.dialog = 'export'
  flushSync()
  await fireEvent.click(document.querySelector('[title="Export as HTML"]')!)
  await tick()
  const generate = [...document.querySelectorAll('button')].find(
    (button) => button.textContent?.trim() === 'Generate semantic code',
  )!
  await fireEvent.click(generate)
  await vi.waitFor(() =>
    expect(config.askAgent).toHaveBeenCalledExactlyOnceWith(
      semanticCodePrompt('site', 'Garden club'),
    ),
  )
  expect(config.askAi).not.toHaveBeenCalled()
  expect(config.onOpenCode).not.toHaveBeenCalled()
  expect(ui.dialog).toBeNull()
})
