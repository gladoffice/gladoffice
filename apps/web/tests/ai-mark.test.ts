// SPDX-License-Identifier: Apache-2.0
// The one AI mark (docs/spec/ai.md, AI mark): every control that sends content to the user's
// AI provider shows the same small star, from the one component in @gladoffice/ui, with the
// tooltip "Uses your AI provider"; on-device features never do. Rendered checks: Docs'
// context menu (apps/docs/tests/context-menu.test.ts) and the image editor's Smart fill
// (packages/image-editor/tests/ai-fill-mode.test.ts).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import { icon } from '../src/icons'
import {
  AI_MARK_PATH,
  AI_MARK_STYLE,
  AI_MARK_SVG,
  aiMarkTip,
  loadAiMarkStrings,
} from '@gladoffice/ui/ai-mark'

const src = (path: string) => readFileSync(resolve(__dirname, '../../..', path), 'utf8')

/** each file and how many AI controls in it show the mark */
const AI_CONTROLS: readonly (readonly [string, number])[] = [
  // Review › Editor (F7), Translate, AI Resolve Comments, AI Revision Summary
  ['apps/docs/src/web-svelte/Review.svelte', 4],
  // the right-click Synonyms and Translate (the items marked `ai`)
  ['apps/docs/src/web-svelte/ContextMenuPanel.svelte', 1],
  // Ask AI on a selection
  ['apps/docs/src/web-svelte/AiAskPopover.svelte', 1],
  // Review › Translate (the menu marked `ai`)
  ['apps/sheets/src/chrome/RibbonItem.svelte', 1],
  // Ask AI on a selection and its presets
  ['apps/pdf/src/app/components/ai/PdfAgentActions.svelte', 2],
  // Slides' AI review
  ['packages/artboard/src/components/toolbar/SlideReview.svelte', 1],
  // Generate a picture…, and the Generate that sends it (Generative fill's too)
  ['packages/artboard/src/components/toolbar/GeneratePictureButton.svelte', 1],
  ['packages/ai-web/src/PictureDialog.svelte', 1],
  // Generate semantic code
  ['packages/artboard/src/components/dialogs/ExportHtmlOptions.svelte', 1],
]
/** on-device features: background removal, select subject, OCR, trace, local speech, Smart fill, Smart Upscale & Enhance */
const LOCAL: readonly string[] = [
  'packages/cutout/src/RemoveBackgroundDialog.svelte',
  'packages/image-editor/src/tools/select2/QuickSelectOptions.svelte',
  'apps/pdf/src/app/components/dialogs/OcrDialog.svelte',
  'apps/svg/src/trace/TraceDialog.svelte',
  'packages/artboard/src/components/video/audio/AddClipMenu.svelte',
  'apps/audio/src/AudioEditor.svelte',
  'packages/image-editor/src/tools/ai-fill/AiFillOption.svelte',
  'packages/cutout/src/UpscaleDialog.svelte',
]

it('every control that sends content to the AI provider shows the one AI mark', () => {
  for (const [file, count] of AI_CONTROLS) {
    const source = src(file)
    // loaded apart from its control through the one loader, so a failed load never hides the
    // control nor reloads the page: an await block with a {:catch}, or a lazy part whose
    // failure goes to its own quiet report
    expect(source, file).toContain("import { loadAiMark } from '@gladoffice/ui/ai-mark-load'")
    expect(source, file).toContain('loadAiMark')
    expect(source, file).not.toContain('@gladoffice/ui/svelte/AiMark.svelte')
    expect(source, file).toMatch(/\{:catch\}|\.need\(\(\) => \(markFailed = true\)\)/)
    // one snippet drawn by every control, or the mark in each control
    const rendered = source.match(/\{@render aiMark\(\)\}/g)?.length
    const drawn = source.match(/<(?:AiMark|ai\.default|mark\.component)\b/g)?.length ?? 0
    expect(rendered ?? drawn, file).toBe(count)
  }
  // the editors' own AI entries moved into the agent dock (owner design 2026-12-05): the top
  // bar's Annotate for AI (kept only for an outside AI) and Music's AI button carry no mark
  for (const file of [
    'packages/artboard/src/components/toolbar/TopBar.svelte',
    'apps/music/src/MusicToolbar.svelte',
  ])
    expect(src(file), file).not.toContain('loadAiMark')
  // Sheets' Ask AI on a selection is React: the same span, path and tooltip, loaded when shown
  const ask = src('apps/sheets/src/renderer/ai/AiSelectionAsk.tsx')
  expect(ask).not.toContain("from '@gladoffice/ui/ai-mark'")
  // the same loader and cache as every Svelte control
  expect(ask).toContain("import { loadAiMark } from '@gladoffice/ui/ai-mark-load'")
  expect(ask).toMatch(
    /className="gladoffice-ai-mark"\s+style=\{mark\.style\}\s+aria-hidden\s+title=\{mark\.tip\}/,
  )
  expect(ask).toContain('loadAiMarkStrings(lang)')
  expect(ask).toContain('AI_MARK_STYLE.split')
  expect(ask).toContain('<path d={mark.path} />')
  expect(ask.match(/<AiMark\b/g)).toHaveLength(1)
  // the earlier badges are gone
  for (const [file] of AI_CONTROLS) expect(src(file), file).not.toContain('copilot-badge')
})

it('no on-device feature shows the AI mark', () => {
  for (const file of LOCAL) expect(src(file), file).not.toMatch(/AiMark|ai-mark|AI_MARK/)
})

it("the AI mark is the AI button's star, filled, with the tooltip Uses your AI provider", async () => {
  // the star of the shell's AI button
  expect(icon('ai')).toContain(`d="${AI_MARK_PATH}"`)
  expect(AI_MARK_SVG).toContain(`<path d="${AI_MARK_PATH}"/>`)
  expect(AI_MARK_SVG).toContain('fill="currentColor"')
  expect(AI_MARK_SVG).toContain('aria-hidden="true"')
  expect(aiMarkTip('en')).toBe('Uses your AI provider')
  // English until the language's dictionary arrives, then the translation
  expect(aiMarkTip('fr')).toBe('Uses your AI provider')
  expect((await loadAiMarkStrings('fr')).tip).toBe('Utilise votre fournisseur d’AI')
  await vi.waitFor(() => expect(aiMarkTip('fr')).toBe('Utilise votre fournisseur d’AI'))
  // its class is not an ai-* class: the AI gate hides it only with its control; its look is
  // inline (no CSS in any first open), in a theme token
  expect(AI_MARK_STYLE).toContain('color:var(--color-brand-secondary)')
  expect(src('packages/ui/src/svelte/AiMark.svelte')).toMatch(
    /class="gladoffice-ai-mark" style=\{AI_MARK_STYLE\}/,
  )
})
