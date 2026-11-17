// SPDX-License-Identifier: Apache-2.0
// Coverage map part b (docs/testing/coverage.md): Layout and Design ribbon commands checked in the
// document and in the saved DOCX, through the whole Docs root.
import { expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { strFromU8, unzipSync } from 'fflate'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import { parseDocx, readSections, readSectionSettings } from '@gladoffice/docx-engine'
import {
  MARGIN_PRESETS,
  PAPER_SIZES,
  LAST_CUSTOM_MARGINS_KEY,
} from '../src/renderer/layout-ribbon-model'
import { THEME_COLOR_PRESETS, THEME_FONT_PRESETS } from '../src/renderer/design-ribbon-model'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'

type View = Awaited<ReturnType<typeof nativeRetirementDocs>>

async function open(text = 'Alpha paragraph') {
  const view = await nativeRetirementDocs()
  view.controller.editor.commands.insertContent(text)
  flushSync()
  return view
}
function click(node: HTMLElement) {
  node.click()
  flushSync()
}
function tab(view: View, name: string) {
  click(view.target.querySelector<HTMLElement>(`[data-ribbon-tab="${name}"]`)!)
}
/** opens a page ribbon menu and picks the item with that coverage id (data-command) and value */
function pick(view: View, menu: string, command: string, value?: string) {
  click(view.target.querySelector<HTMLElement>(`[data-page-menu="${menu}"]`)!)
  const item = view.target.querySelector<HTMLButtonElement>(
    `[data-rb-panel] [data-command="${command}"]${value === undefined ? '' : `[data-value="${value}"]`}`,
  )
  expect(item, `${command} ${value ?? ''}`).not.toBeNull()
  expect(item!.disabled).toBe(false)
  click(item!)
}
const en = (key: StringKey) => translate('en', key)
/** what the Quick Access Undo button runs (Docs.svelte onUndo) */
function undo(view: View) {
  view.controller.editor.chain().focus().undo().run()
  flushSync()
}
async function saved(view: View) {
  const { bytes } = await view.controller.serializeDocument()
  return { parsed: await parseDocx(bytes), files: unzipSync(bytes) }
}
const xmlOf = (files: Record<string, Uint8Array>, path: string) => strFromU8(files[path]!)

it.each([
  ['next page', 'nextPage'],
  ['continuous', 'continuous'],
  ['even page', 'evenPage'],
  ['odd page', 'oddPage'],
] as const)(
  'Layout › Breaks › %s adds a section of that kind to the document and the DOCX',
  async (_name, kind) => {
    const view = await open()
    view.controller.editor.commands.setTextSelection(6)
    tab(view, 'layout')
    pick(view, 'sectbreak', 'layout.section-break', kind)
    // the break paragraph carries a copy of the section's sectPr in the document
    let breaks = 0
    view.controller.editor.state.doc.forEach((node) => {
      if (String(node.attrs.genXml ?? '').includes('<w:sectPr')) breaks++
    })
    expect(breaks).toBe(1)
    const { parsed, files } = await saved(view)
    const sections = readSections(parsed)
    expect(sections).toHaveLength(2)
    // the new section's own sectPr carries the kind; the document's final one stays as it was
    expect(sections[1]!.startType).toBe(kind)
    const xml = xmlOf(files, 'word/document.xml')
    if (kind === 'nextPage') expect(xml).not.toMatch(/<w:type w:val="(?!nextPage)/)
    else expect(xml).toContain(`<w:type w:val="${kind}"/>`)
  },
)

it('Layout › Margins presets set the section margins in the saved DOCX', async () => {
  for (const preset of MARGIN_PRESETS.filter((p) => !p.mirror).slice(0, 3)) {
    const view = await open()
    tab(view, 'layout')
    pick(view, 'margins', 'layout.margins', preset.key)
    const { parsed } = await saved(view)
    expect(readSectionSettings(parsed)).toMatchObject({
      marginTop: preset.top,
      marginBottom: preset.bottom,
      marginLeft: preset.left,
      marginRight: preset.right,
    })
  }
})

it('Layout › Margins › Mirrored sets mirror margins in the saved DOCX', async () => {
  const mirrored = MARGIN_PRESETS.find((p) => p.mirror)!
  const view = await open()
  tab(view, 'layout')
  pick(view, 'margins', 'layout.margins', mirrored.key)
  const { parsed } = await saved(view)
  expect(parsed.mirrorMargins).toBe(true)
  expect(readSectionSettings(parsed)).toMatchObject({ marginLeft: mirrored.left })
})

it('Layout › Margins › Last Custom Setting applies the stored custom margins', async () => {
  const custom = { top: 720, right: 1080, bottom: 720, left: 2160 }
  localStorage.setItem(LAST_CUSTOM_MARGINS_KEY, JSON.stringify(custom))
  const view = await open()
  tab(view, 'layout')
  pick(view, 'margins', 'layout.margin-last-custom')
  const { parsed } = await saved(view)
  expect(readSectionSettings(parsed)).toMatchObject({
    marginTop: 720,
    marginRight: 1080,
    marginLeft: 2160,
  })
})

it('Layout › Size presets set the page size in the saved DOCX', async () => {
  for (const paper of PAPER_SIZES.filter((p) => p.key !== 'letter').slice(0, 2)) {
    const view = await open()
    tab(view, 'layout')
    pick(view, 'paper', 'layout.paper', paper.key)
    const { parsed } = await saved(view)
    expect(readSectionSettings(parsed)).toMatchObject({ pageWidth: paper.w, pageHeight: paper.h })
  }
})

it('Design › Fonts and Colors set the saved theme, each one undo step', async () => {
  const fonts = THEME_FONT_PRESETS.find((p) => p.nameKey === 'ribbonThemeFontTimes')!
  const colors = THEME_COLOR_PRESETS.find((p) => p.nameKey === 'ribbonColorGreen')!
  const view = await open()
  tab(view, 'design')
  pick(view, 'themefonts', 'design.themefonts', fonts.nameKey)
  pick(view, 'themecolors', 'design.themecolors', colors.nameKey)
  let { parsed } = await saved(view)
  expect(parsed.themeFonts).toMatchObject({ major: fonts.fonts.major, minor: fonts.fonts.minor })
  expect(parsed.themeColors).toMatchObject({ accent1: colors.colors.accent1 })
  undo(view)
  ;({ parsed } = await saved(view))
  expect(parsed.themeColors?.accent1).not.toBe(colors.colors.accent1)
  expect(parsed.themeFonts).toMatchObject({ major: fonts.fonts.major })
})

it('Design › Watermark presets set and Remove Watermark clears the saved watermark', async () => {
  const view = await open()
  tab(view, 'design')
  pick(view, 'watermark', 'design.watermark', 'ribbonWatermarkDraft')
  expect((await saved(view)).parsed.watermarkText).toBe(en('ribbonWatermarkDraft'))
  pick(view, 'watermark', 'design.watermark', 'remove')
  expect((await saved(view)).parsed.watermarkText ?? null).toBeNull()
})

const DESIGN_MD = [
  '# Acme — design system',
  '```css',
  ':root {',
  '  --color-bg: #FFFFFF; --color-surface: #F4F4F4; --color-text: #10203A;',
  '  --color-text-muted: #4A5568; --color-primary: #E4572E; --color-secondary: #17BEBB;',
  "  --color-accent: #FFC914; --font-heading: 'Calibri', sans-serif; --font-body: 'Calibri', serif;",
  '  --text-h1: 40px; --text-h2: 32px; --text-h3: 24px; --text-h4: 20px; --text-body: 16px;',
  '}',
  '```',
].join('\n')

it('Design › Themes › Import DESIGN.md sets the saved theme and heading sizes in one undo step', async () => {
  const view = await open()
  const before = await saved(view)
  tab(view, 'design')
  click(view.target.querySelector<HTMLElement>('[data-page-menu="theme"]')!)
  const input = view.target.querySelector<HTMLInputElement>('[data-designmd-file]')!
  const pickerOpened = vi.spyOn(input, 'click').mockImplementation(() => {})
  click(view.target.querySelector<HTMLElement>('[data-command="design.import-design-md"]')!)
  expect(pickerOpened).toHaveBeenCalledOnce()
  Object.defineProperty(input, 'files', {
    configurable: true,
    value: [new File([DESIGN_MD], 'DESIGN.md', { type: 'text/markdown' })],
  })
  input.dispatchEvent(new Event('change', { bubbles: true }))
  let after = before
  await vi.waitFor(
    async () => {
      after = await saved(view)
      expect(after.parsed.themeColors).toMatchObject({ accent1: 'E4572E', accent2: '17BEBB' })
    },
    { timeout: 30_000 },
  )
  expect(xmlOf(after.files, 'word/styles.xml')).toMatch(
    /w:styleId="Heading1"[\s\S]*?<w:sz w:val="60"\/>/,
  )
  undo(view)
  const undone = await saved(view)
  expect(undone.parsed.themeColors?.accent1).toBe(before.parsed.themeColors?.accent1)
  expect(xmlOf(undone.files, 'word/styles.xml')).not.toMatch(
    /w:styleId="Heading1"[\s\S]*?<w:sz w:val="60"\/>/,
  )
}, 120_000)
