// SPDX-License-Identifier: Apache-2.0
// The automated accessibility scan of GladOffice's own interface (docs/spec/accessibility.md,
// Automated scan): axe-core in Home, the shell's pages and dialogs, and every editor and viewer
// in the registry, the editor's frame included. A manual release check (docs/spec/quality.md,
// Release checks; owner decision 2026-11-22): `bun run check:a11y`, never on pushes, the
// nightly run or a deploy. Its own config keeps it out of the E2E suites. The test names are
// the acceptance list in the spec.
//
// GLADOFFICE_A11Y_REPORT=<file.jsonl> also appends every violation found, one JSON line each,
// and the Tab walks to <file>-tab.jsonl (the audit's raw data; a failed test restarts the
// worker, so each result is written as it comes).
import { appendFileSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { expect, test, type Frame, type Page } from '@playwright/test'
import {
  homeCardRegistry,
  homePageCards,
  kindRegistry,
  type HomeCardEntry,
} from '../../apps/web/src/shell-registry'
import {
  editor,
  fallbackFileApis,
  feature3d,
  featureSvg,
  featureVideo,
  fileMenuItem,
  openFile,
  pickMenu,
  repoRoot,
  type Kind,
} from '../web/helpers'
import { configureProvider } from '../web/agent-helpers'
import { closeAiDock, openAiSettings } from '../web/bar-menu-helpers'
import { pictographs } from '../web/label-in-name-helpers'

const axeSource = readFileSync(createRequire(__filename).resolve('axe-core/axe.min.js'), 'utf8')

/**
 * What the scan judges: WCAG 2.1 A and AA. Contrast is left to ui-consistency.spec.ts, which
 * measures chrome text against its composed background in both themes on every push and leaves
 * document content out (docs/testing/ui-consistency.md).
 */
const runOptions = {
  runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
  rules: { 'color-contrast': { enabled: false } },
  iframes: false,
  resultTypes: ['violations'],
}

/**
 * Document content is the user's, not the interface (docs/spec/accessibility.md, Scope): a
 * page's text, a slide, a canvas, a viewer's content. Each selector says what it holds.
 */
const content = [
  // Docs' pages and any other editable text surface
  '[contenteditable="true"]',
  // the drawing surfaces: artboard, PDF pages, image, SVG, 3D, video frames
  'canvas',
  // a sandboxed frame that shows the user's own content (e-book, mail, a site's preview)
  'iframe[sandbox]',
]

interface Finding {
  where: string
  rule: string
  impact: string | null
  help: string
  targets: string[]
  html: string[]
}

/** appends one result to the report (GLADOFFICE_A11Y_REPORT), if one is asked for */
function report(suffix: string, value: unknown) {
  const out = process.env.GLADOFFICE_A11Y_REPORT
  if (out)
    appendFileSync(out.replace(/(\.jsonl?)?$/, `${suffix}.jsonl`), JSON.stringify(value) + '\n')
}

/** axe in one frame; violations as findings, null when `only` matches nothing there */
async function scanFrame(frame: Frame, where: string, only?: string): Promise<Finding[] | null> {
  if (!(await frame.evaluate(() => 'axe' in window))) await frame.evaluate(axeSource)
  if (only && !(await frame.locator(only).count())) return null
  const result = await frame.evaluate(
    ({ options, exclude, only, pictographs }) => {
      const run = (window as unknown as { axe: { run: (...a: unknown[]) => Promise<unknown> } }).axe
        .run
      const include = only ? [...document.querySelectorAll(only)] : [document]
      type Result = { violations: { id: string; nodes: { target: string[] }[] }[] }
      return (run({ include, exclude: exclude.map((s) => [s]) }, options) as Promise<Result>).then(
        (result) => {
          // a pictograph's letters are not its label
          for (const v of result.violations)
            if (v.id === 'label-content-name-mismatch')
              v.nodes = v.nodes.filter(
                (n) => !document.querySelector(n.target.at(-1)!)?.matches(pictographs.join(',')),
              )
          result.violations = result.violations.filter((v) => v.nodes.length)
          return result
        },
      )
    },
    { options: runOptions, exclude: content, only, pictographs },
  )
  const violations = (
    result as {
      violations: {
        id: string
        impact: string | null
        help: string
        nodes: { target: unknown[]; html: string }[]
      }[]
    }
  ).violations
  return violations
    .filter((v) => v.nodes.length)
    .map((v) => ({
      where,
      rule: v.id,
      impact: v.impact,
      help: v.help,
      targets: v.nodes.slice(0, 12).map((n) => n.target.map(String).join(' >>> ')),
      html: v.nodes.slice(0, 12).map((n) => n.html.slice(0, 200)),
    }))
}

/** the shell page and every same-origin frame of the active editor; `only` limits it */
async function scan(page: Page, where: string, only?: string): Promise<Finding[]> {
  await page.evaluate(() => document.fonts.ready)
  const shell = await scanFrame(page.mainFrame(), `${where} (shell)`, only)
  let scanned = shell !== null
  const found = shell ?? []
  for (const frame of page.mainFrame().childFrames()) {
    const element = await frame.frameElement()
    const editorFrame = await element.evaluate(
      (el: Element) =>
        !!el.closest('.editor-panel:not([hidden])') &&
        el.hasAttribute('data-editor-kind') &&
        !el.hasAttribute('sandbox'),
    )
    if (!editorFrame) continue
    const inFrame = await scanFrame(frame, `${where} (editor frame)`, only)
    if (inFrame) scanned = true
    found.push(...(inFrame ?? []))
  }
  // a selector that matches nothing would pass without scanning anything
  if (!scanned) throw new Error(`${where}: ${only} matched nothing`)
  for (const finding of found) report('', finding)
  return found
}

/** what a failing test prints: one line per rule and where it is */
const summary = (found: Finding[]) =>
  found.map(
    (f) => `${f.where}: ${f.rule} (${f.impact}) ${f.help}: ${f.targets.join(', ')} | ${f.html[0]}`,
  )

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.setViewportSize({ width: 1280, height: 800 })
})

test('Home has no axe violations', async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('.create-card').first()).toBeVisible()
  expect(summary(await scan(page, 'home'))).toEqual([])
})

test('Settings has no axe violations', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('button', { name: 'Settings', exact: true }).first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(summary(await scan(page, 'settings'))).toEqual([])
})

test('Download & storage has no axe violations', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('button', { name: 'Download & storage', exact: true }).first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(summary(await scan(page, 'download-storage'))).toEqual([])
})

test('the AI settings and the AI dock have no axe violations', async ({ page }) => {
  await page.goto('./')
  await page.locator('.create-card.docs').click()
  await editor(page, 'docs')
  await openAiSettings(page)
  await expect(page.locator('#ai-panel')).toBeVisible()
  const found = await scan(page, 'ai settings', '#agent-dock, #ai-button')
  await closeAiDock(page)
  // memory only, and nothing is sent: the dock opens, nothing runs
  await configureProvider(page)
  await page.locator('#ai-button').click()
  await expect(page.locator('#agent-dock')).toBeVisible()
  found.push(...(await scan(page, 'ai dock', '#agent-dock, #ai-button')))
  expect(summary(found)).toEqual([])
})

test('the template library has no axe violations', async ({ page }) => {
  await page.goto('./#/templates')
  await expect(page.locator('.template-card, [data-template-id]').first()).toBeVisible()
  expect(summary(await scan(page, 'templates'))).toEqual([])
})

for (const { id, route } of homePageCards) {
  test(`${id} page has no axe violations`, async ({ page }) => {
    await page.goto(`./${route}`)
    await page.waitForLoadState('networkidle')
    expect(summary(await scan(page, id))).toEqual([])
  })
}

const on = { svg: featureSvg, video: featureVideo, '3d': feature3d }
const cards = (homeCardRegistry as readonly HomeCardEntry[]).filter(
  (card) => !card.feature || on[card.feature],
)

for (const card of cards) {
  test(`${card.id} has no axe violations, its File menu open too`, async ({ page }) => {
    await page.goto('./')
    await page.locator(`.create-card.${card.id}`).click()
    const root = await editor(page, card.kind)
    await page.waitForTimeout(500)
    const found = await scan(page, card.id)
    await root.locator('.gladoffice-file-menu-trigger').click()
    await expect(root.getByRole('menu').first()).toBeVisible()
    found.push(...(await scan(page, `${card.id} File menu`, '[role="menu"]')))
    expect(summary(found)).toEqual([])
  })
}

const samples = resolve(repoRoot, 'e2e/fixtures/conversion-matrix')
const viewerFile: Partial<
  Record<Kind, string | { name: string; mimeType: string; buffer: Buffer }>
> = {
  ebook: `${samples}/matrix.epub`,
  archive: `${samples}/matrix.tar`,
  font: `${samples}/viewers/matrix.otf`,
  email: `${samples}/viewers/mail.eml`,
  calendar: `${samples}/matrix.ics`,
  notebook: `${samples}/matrix.ipynb`,
  video: `${samples}/viewers/clip.mp4`,
  model: `${samples}/viewers/cube.glb`,
  paged: resolve(repoRoot, 'packages/djvu/tests/fixtures/bundle.djvu'),
  cad: `${samples}/matrix.dxf`,
  hex: { name: 'mystery.xyz', mimeType: '', buffer: Buffer.alloc(512, 0x07) },
}

for (const kind of (Object.keys(kindRegistry) as Kind[]).filter(
  (k) => 'viewer' in kindRegistry[k],
)) {
  test(`${kind} viewer has no axe violations`, async ({ page }) => {
    const file = viewerFile[kind]
    if (!file) throw new Error(`a11y-scan.spec.ts: no sample file for the ${kind} viewer`)
    await page.goto('./')
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Open or drop a file', exact: false }).click()
    await (await chooser).setFiles(file)
    await editor(page, kind)
    await page.waitForTimeout(500)
    expect(summary(await scan(page, `${kind} viewer`))).toEqual([])
  })
}

/**
 * Each Home-card editor with content: some controls only show, or only change, once there is
 * something to edit (a scene strip's thumbnails, a timeline's bars). A file to open, or for the
 * artboard kinds a catalogue template.
 */
const sample: Record<string, { file: string } | { template: string }> = {
  docs: { file: `${samples}/matrix.docx` },
  sheets: { file: `${samples}/matrix.xlsx` },
  slides: {
    file: resolve(repoRoot, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx'),
  },
  design: { template: 'poster-dieppe-kite-festival-g2267' },
  web: { template: 'website-four-weathers-tea-room-g30406' },
  movie: { template: 'video-how-a-battery-stores-energy-g35211' },
  pdf: { file: `${samples}/matrix.pdf` },
  image: { file: `${samples}/viewers/photo.png` },
  svg: { file: `${samples}/viewers/drawing.svg` },
  code: { file: `${samples}/matrix.json` },
  music: { file: resolve(repoRoot, 'fixtures/music/morning-light.gladmusic') },
  audio: { file: `${samples}/viewers/tone.wav` },
  subtitles: { file: `${samples}/matrix.srt` },
  scene3d: { file: `${samples}/viewers/cube.glb` },
}

for (const card of cards) {
  test(`${card.id} with a sample has no axe violations`, async ({ page }) => {
    const source = sample[card.id]
    if (!source) throw new Error(`a11y-scan.spec.ts: no sample for the ${card.id} card`)
    if ('template' in source) await page.goto(`./new?template=${source.template}`)
    else {
      await page.goto('./')
      // a GLB opens in the model viewer unless Open with says the 3D editor
      if (card.id === 'scene3d')
        await page.evaluate(() =>
          localStorage.setItem('gladoffice.shell.openWith:model', 'scene3d'),
        )
      const chooser = page.waitForEvent('filechooser')
      await page.getByRole('button', { name: 'Open or drop a file', exact: false }).click()
      await (await chooser).setFiles(source.file)
    }
    await editor(page, card.kind)
    await page.waitForTimeout(1500)
    expect(summary(await scan(page, `${card.id} with a sample`))).toEqual([])
  })
}

/**
 * Panels and dialogs that only show after a click, each scanned on its own (`only`)
 * (docs/spec/accessibility.md, Automated scan).
 */
test("the image editor's Looks and Auto Enhance dialogs have no axe violations", async ({
  page,
}) => {
  await page.goto('./')
  await openFile(page, `${samples}/viewers/photo.png`)
  const root = await editor(page, 'image')
  await root.locator('[data-pe-filter-menu]').click()
  await root.locator('[data-pe-command-looks]').click()
  const looks = root.locator('[data-pe-dialog] [data-pe-looks]')
  await expect(looks.locator('[role="option"]').first()).toBeVisible()
  await expect(looks.locator('[role="option"][aria-busy="true"]')).toHaveCount(0)
  const found = await scan(page, 'image Looks', '[data-pe-dialog]')
  await page.keyboard.press('Escape')
  await expect(root.locator('[data-pe-dialog]')).toHaveCount(0)
  await root.locator('[data-pe-image-menu]').click()
  await root.locator('[data-pe-command-autoEnhance]').click()
  await expect(root.locator('[data-pe-dialog] [data-pe-auto-step]').first()).toBeVisible()
  found.push(...(await scan(page, 'image Auto Enhance', '[data-pe-dialog]')))
  expect(summary(found)).toEqual([])
})

test("the image editor's brush settings and preset picker have no axe violations", async ({
  page,
}) => {
  await page.goto('./#/new/image')
  const root = await editor(page, 'image')
  await expect(root.locator('[data-pe-canvas]')).toBeVisible()
  await root.locator('[data-pe-brush-settings]').click()
  await expect(root.locator('[data-pe-brush-panel]')).toBeVisible()
  const found = await scan(page, 'image brush settings', '[data-pe-brush-panel]')
  await root.locator('[data-pe-brush-close]').click()
  await expect(root.locator('[data-pe-brush-panel]')).toHaveCount(0)
  await root.locator('[data-pe-brush-preset]').click()
  await expect(root.locator('[data-pe-preset-picker]')).toBeVisible()
  found.push(...(await scan(page, 'image preset picker', '[data-pe-preset-picker]')))
  expect(summary(found)).toEqual([])
})

test("a design's code element and map controls have no axe violations", async ({ page }) => {
  await page.goto('./')
  await page.locator('.create-card.design').click()
  const frame = await editor(page, 'design')
  const elements = frame.getByRole('button', { name: 'Elements', exact: true }).first()
  await elements.click()
  await frame.locator('[data-insert-code]').click()
  await frame.locator('[data-code-controls]').click()
  await expect(frame.locator('[data-code-script]')).toBeVisible()
  const found = await scan(page, 'design code element', '.artboard-pop:has([data-code-script])')
  await page.keyboard.press('Escape')
  // the Elements button toggles its panel, which may still be open
  const insertMap = frame.locator('[data-insert-map]')
  if (!(await insertMap.isVisible())) await elements.click()
  await insertMap.click()
  await frame.locator('[data-map-controls]').click({ timeout: 30_000 })
  await expect(frame.locator('[data-map-panel]')).toBeVisible()
  found.push(...(await scan(page, 'design map', '[data-map-panel]')))
  expect(summary(found)).toEqual([])
})

test("SVG Vector's Code mode has no axe violations", async ({ page }) => {
  await page.goto('./')
  await page.locator('.create-card.svg').click()
  const root = await editor(page, 'svg')
  await root.locator('[data-command="svg.mode.code"]').click()
  await expect(root.getByRole('region', { name: 'Code' })).toBeVisible()
  // the code field loads after its pane
  await expect(root.locator('.cm-content')).toBeVisible()
  expect(summary(await scan(page, 'svg Code mode'))).toEqual([])
})

test("the Video viewer's Save As GIF dialog has no axe violations", async ({ page }) => {
  await page.goto('./')
  await openFile(page, `${samples}/viewers/clip.mp4`)
  await editor(page, 'video')
  await fileMenuItem(page, /^Save As…/)
  const chooser = page.locator('#save-format-dialog')
  await pickMenu(chooser, 'gif')
  await chooser.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('[data-vv-gif]')).toBeVisible()
  const found = await scan(page, 'video Save As GIF', '[data-vv-gif]')
  await page.keyboard.press('Escape')
  expect(summary(found)).toEqual([])
})

interface Stop {
  at: string
  name: string
  shows: boolean
  frame: boolean
}

/**
 * The focused element, followed into editor frames: where it is, its name as a screen reader
 * would start to read it, and whether its focus shows (it looks different once blurred). It
 * leaves the element focused.
 */
function focusStop(page: Page): Promise<Stop> {
  return page.evaluate(() => {
    let doc: Document = document
    let element = doc.activeElement
    let frame = false
    while (element instanceof HTMLIFrameElement && element.contentDocument) {
      doc = element.contentDocument
      element = doc.activeElement
      frame = true
    }
    if (!element || element === doc.body) return { at: 'body', name: '', shows: false, frame }
    const el = element as HTMLElement
    const at = `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${String(el.className).split(' ').filter(Boolean).slice(0, 2).join('.')}`
    const labelled = el
      .getAttribute('aria-labelledby')
      ?.split(/\s+/)
      .map((id) => doc.getElementById(id)?.textContent ?? '')
      .join(' ')
    const name = (
      el.getAttribute('aria-label') ||
      labelled ||
      (el as HTMLInputElement).labels?.[0]?.textContent ||
      el.textContent ||
      el.getAttribute('title') ||
      el.getAttribute('placeholder') ||
      ''
    )
      .trim()
      .slice(0, 60)
    if (el.isContentEditable) return { at, name, shows: true, frame }
    const look = () => {
      // a looping animation (a spinner) cannot finish; it is no focus ring
      for (const animation of el.getAnimations({ subtree: true }))
        if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish()
      const style = getComputedStyle(el)
      return [
        style.outlineStyle === 'none' ? 'none' : `${style.outlineWidth} ${style.outlineColor}`,
        style.boxShadow,
        style.backgroundColor,
        style.borderColor,
        style.color,
        style.textDecorationLine,
      ].join('|')
    }
    const focused = look()
    el.blur()
    const blurred = look()
    ;(el as HTMLElement & { focus(o?: object): void }).focus({
      focusVisible: true,
      preventScroll: true,
    })
    return { at, name, shows: focused !== blurred, frame }
  })
}

/** Tab from the top of the page, at most `limit` times: the stops in order */
async function tabWalk(page: Page, limit: number, key = 'Tab'): Promise<Stop[]> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  const stops: Stop[] = []
  for (let i = 0; i < limit; i++) {
    await page.keyboard.press(key)
    stops.push(await focusStop(page))
  }
  return stops
}

test('Home: Tab walk', async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('.create-card').first()).toBeVisible()
  report('-tab', { where: 'home', stops: await tabWalk(page, 60) })
})

for (const card of cards) {
  test(`${card.id}: Tab walk`, async ({ page }) => {
    await page.goto('./')
    await page.locator(`.create-card.${card.id}`).click()
    await editor(page, card.kind)
    await page.waitForTimeout(500)
    report('-tab', { where: card.id, stops: await tabWalk(page, 80) })
  })
}
