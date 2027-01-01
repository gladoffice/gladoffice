// SPDX-License-Identifier: Apache-2.0
import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Download,
  type FrameLocator,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { isViewer } from '../../apps/web/src/file-kind'
import {
  homeCardRegistry,
  kindBuild,
  kindRegistry,
  type HomeCardEntry,
  type PageKindOf,
} from '../../apps/web/src/shell-registry'

/**
 * the editors and viewers mounted directly in the page (Svelte), not in an iframe
 * (apps/web/src/shell-registry.ts, `mount` of `kindBuild`)
 */
export type PageKind = PageKindOf
export type Kind = keyof typeof kindRegistry
/** React islands run in an iframe; Svelte editors mount directly in the page. */
export type EditorRoot = FrameLocator | Locator
const pageKinds: Kind[] = (Object.keys(kindRegistry) as Kind[]).filter(
  (kind) => kindBuild[kind].mount === 'page',
)
/** the kinds that hold work, each with the address of a new one (a viewer only converts) */
export const editableKinds = homeCardRegistry
  .filter(({ kind }, i, all) => !isViewer(kind) && all.findIndex((c) => c.kind === kind) === i)
  .map(({ kind, newTypes }) => ({ kind, type: newTypes[0]![0] }))
/** starts a new document as a person does: from its Home card, or on the page that has it */
export async function newFromHome(page: Page, card: Pick<HomeCardEntry, 'id' | 'page'>) {
  await page.goto('./')
  await page.locator(`.create-card.${card.page ?? card.id}`).click()
  if (card.page) await page.locator(`.viewer-choice.${card.id} a`).click()
}
export const repoRoot = resolve(__dirname, '../..')
/** a jar on a plain background, 512 × 512, in git (CC0; ASSET-MODIFICATIONS.md, E2E photo fixture) */
export const JAR_PHOTO = resolve(repoRoot, 'e2e/fixtures/photo/jar.webp')
/** the build under test, for the specs that depend on what it ships */
export const testDist = resolve(process.env.GLADOFFICE_TEST_DIST ?? resolve(repoRoot, 'dist'))

/**
 * Whether the build under test is sparse: no template pictures, so none of the image
 * library's either (docs/spec/architecture.md, Sparse worktrees; the push tier's build). The
 * specs that need them start with `test.skip(sparseBuild, sparseNoPictures)`.
 */
export const sparseBuild = ((): boolean => {
  try {
    return (
      JSON.parse(readFileSync(resolve(testDist, 'gladoffice-build.json'), 'utf8')).sparse === true
    )
  } catch {
    return false
  }
})()
export const sparseNoPictures =
  'a sparse build has no template pictures (the release suites run it)'

export const AI_FILL_MODEL = 'migan_pipeline_fp16.onnx'

/**
 * Whether the app under test has the AI fill's model: a build without the optional inpaint
 * pack (the push tier's) leaves it out of its models' list, cutout/<hash>/files.json
 * (apps/web/config/heavy-files.ts); with no build, the dev server serves the checkout's.
 */
export function shipsAiFill(): boolean {
  const cutout = resolve(testDist, 'cutout')
  if (!existsSync(resolve(testDist, 'gladoffice-build.json')) || !existsSync(cutout))
    return existsSync(resolve(repoRoot, 'packages/cutout/inpaint', AI_FILL_MODEL))
  return readdirSync(cutout).some((hash) => {
    const list = resolve(cutout, hash, 'files.json')
    return existsSync(list) && Object.hasOwn(JSON.parse(readFileSync(list, 'utf8')), AI_FILL_MODEL)
  })
}

/**
 * Two lanes never share a spec's own server port (docs/testing/e2e.md, Ports). A page loads
 * outside content from its own port + 10, so offsets step by 20.
 */
export function lanePort(offset: number): number {
  const preview = new URL(process.env.GLADOFFICE_TEST_URL ?? 'http://127.0.0.1:4174')
  return Number(preview.port || 4174) + offset
}

/**
 * Console messages that mean a cross-origin load was refused (CORS, CORP/COEP, CSP), from the
 * page and its editor frames.
 */
export function watchRefusals(page: Page): string[] {
  const refusals: string[] = []
  page.on('console', (message) => {
    const text = message.text()
    if (/CORS|Cross-Origin|Content Security Policy|Content-Security-Policy/i.test(text))
      refusals.push(text)
  })
  return refusals
}

const NOT_FOUND = 'Failed to load resource: the server responded with a status of 404 (Not Found)'

/**
 * Leaves out of a page's console errors one 404 for each template picture that was not found.
 * The push tier's sparse build has no template pictures (e2e/web/ci-specs.ts), and the Home
 * page, the Templates panel and the service worker fetch them when they get to it, so how
 * many fail depends on timing; console messages carry no URL, so the responses are counted.
 * In a full build a picture that is not found is a fault, and its error stays.
 */
export function withoutMissingPictures(page: Page): (errors: string[]) => string[] {
  if (!sparseBuild) return (errors) => errors
  let missing = 0
  page.on('response', (r) => {
    if (r.status() === 404 && new URL(r.url()).pathname.startsWith('/templates/img/')) missing++
  })
  return (errors) => {
    let skip = missing
    return errors.filter((e) => !(e === NOT_FOUND && skip-- > 0))
  }
}

/**
 * The content origin's page files of the build under test, by page name
 * (apps/web/config/usercontent.ts): the site serves only these content-named files.
 */
export const contentPages = (): Record<string, string> =>
  Object.fromEntries(
    Object.keys(
      JSON.parse(readFileSync(resolve(repoRoot, 'dist-usercontent/desktop-headers.json'), 'utf8')),
    ).map((file) => [file.split('.')[0]!, file]),
  )

// Playwright's WebKit fails every navigation while the network is down (setOffline, or the
// app's origin stopped), even one a service worker answers without touching the network (a
// bare page reproduces it). Run the online half there, then stop explicitly.
export function webkitCannotEmulateOffline(browserName: string): boolean {
  if (browserName !== 'webkit') return false
  test.info().annotations.push({
    type: 'limitation',
    description: 'Offline navigation is not emulable in Playwright WebKit; offline half not run.',
  })
  return true
}

/**
 * Takes the browser offline for a spec's offline half, or says why it cannot and returns false
 * (the spec then stops after its online half). Playwright's Firefox marks only the page
 * offline: the service worker's own requests still reach the network, so an offline half would
 * pass without the offline copy (docs/testing/e2e.md, Firefox under Playwright). The probe asks
 * for a build file the service worker cannot hold; it passes such a request on, so the answer
 * tells whether its requests are cut off too. The page needs a service worker in control.
 */
export async function goOffline(
  page: Page,
  context: BrowserContext,
  browserName: string,
): Promise<boolean> {
  if (webkitCannotEmulateOffline(browserName)) return false
  await context.setOffline(true)
  const reached = await page.evaluate(() =>
    fetch(`assets/offline-probe-${Date.now()}.js`).then(
      () => true,
      () => false,
    ),
  )
  if (!reached) return true
  // only Firefox's emulation is known to miss the service worker; elsewhere it is a failure
  if (browserName !== 'firefox')
    throw new Error("offline emulation did not reach the service worker's requests")
  test.info().annotations.push({
    type: 'limitation',
    description:
      "The service worker's requests stay online under Playwright Firefox's offline emulation; offline half not run.",
  })
  return false
}

/**
 * Whether the build under test has the 3D editor (docs/spec/architecture.md, Feature
 * switches): set GLADOFFICE_FEATURE_3D=on for the test run as for the build. Specs that make
 * or edit 3D content start with `test.skip(!feature3d, feature3dOff)`.
 */
export const feature3d = process.env.GLADOFFICE_FEATURE_3D === 'on'
export const feature3dOff = '3D is off (FEATURE_3D)'
/**
 * Whether the build under test has the SVG editor and new videos (architecture.md, Feature
 * switches): on unless GLADOFFICE_FEATURE_SVG / GLADOFFICE_FEATURE_VIDEO=off is set for the
 * test run as for the build. Their specs start with `test.skip(!featureSvg, featureSvgOff)`
 * and `test.skip(!featureVideo, featureVideoOff)`.
 */
export const featureSvg = process.env.GLADOFFICE_FEATURE_SVG !== 'off'
export const featureSvgOff = 'SVG is off (FEATURE_SVG)'
export const featureVideo = process.env.GLADOFFICE_FEATURE_VIDEO !== 'off'
export const featureVideoOff = 'Video is off (FEATURE_VIDEO)'
/** for specs that count Home's cards with SVG and Video in them */
export const featureSvgAndVideo = featureSvg && featureVideo

/** Firefox exposes native clipboard reads through its testing preference. */
export const clipboardTestOptions = {
  launchOptions: { firefoxUserPrefs: { 'dom.events.testing.asyncClipboard': true } },
}

export async function allowClipboard(context: BrowserContext): Promise<void> {
  const browser = context.browser()!.browserType().name()
  if (browser !== 'firefox')
    await context.grantPermissions(
      browser === 'webkit' ? ['clipboard-read'] : ['clipboard-read', 'clipboard-write'],
    )
}

export type Connection = { type?: string; effectiveType?: string; saveData?: boolean }

/**
 * Report `connection` as `navigator.connection` from the page's first script. A metered one
 * (`saveData`) turns the shell's idle preload off (apps/web/src/prefetch.ts, meteredHere).
 */
export async function emulateConnection(page: Page, connection: Connection): Promise<void> {
  await page.addInitScript((connection) => {
    Object.defineProperty(Navigator.prototype, 'connection', {
      configurable: true,
      get: () => ({ ...connection, addEventListener() {}, removeEventListener() {} }),
    })
  }, connection)
}

export async function fallbackFileApis(page: Page): Promise<void> {
  // Deliberately exercise the real input + download path on every engine.
  await page.addInitScript(() => {
    ;(window as Window & { __gladofficeDebugHooks?: boolean }).__gladofficeDebugHooks = true
    Object.defineProperty(window, 'showOpenFilePicker', { value: undefined, configurable: true })
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true })
  })
}

/** Privacy suites test editor handling without the host's CSP masking a request. */
export async function withoutHostCsp(page: Page, baseURL: string): Promise<void> {
  // Fulfilled documents have no network address space; allow the local control server.
  if (page.context().browser()!.browserType().name() !== 'webkit')
    await page.context().grantPermissions(['local-network-access'], {
      origin: new URL(baseURL).origin,
    })
  await page.context().route('**/*', async (route) => {
    // WebKit routes a book's blob: page too, which no server answers and no host policy is on
    const request = route.request()
    if (request.resourceType() !== 'document' || request.url().startsWith('blob:'))
      return route.continue()
    const response = await route.fetch()
    const headers = response.headers()
    delete headers['content-security-policy']
    await route.fulfill({ response, headers })
  })
}

// The editor shown in the active tab.
async function activeEditor(page: Page): Promise<EditorRoot> {
  const panel = page.locator('.editor-panel:not([hidden])')
  // the shown panel decides, once it is there: right after a file opens it may not be yet,
  // and under load a page editor (Music) was taken for a frame that never came
  await panel.locator('.editor-page, iframe[data-editor-kind]').first().waitFor()
  // a page editor may hold frames of its own (an email's body, a book's pages)
  if (await panel.locator('.editor-page').count()) return panel.locator('.editor-page')
  return page.frameLocator('.editor-panel:not([hidden]) iframe[data-editor-kind]').last()
}

/**
 * Docs' File › Export › HTML asks How much of each font first (font-embedding.md, 7):
 * Export in that dialog, with the choice it shows.
 */
export async function confirmHtmlExport(frame: EditorRoot): Promise<void> {
  await frame
    .getByRole('dialog', { name: 'Export HTML' })
    .getByRole('button', { name: 'Export', exact: true })
    .click()
}

/**
 * An export that draws a font missing here asks first (font-embedding.md, 10): the shell's
 * question names `family`, and Continue writes the file.
 */
export async function continueReplacedFonts(page: Page, family: string): Promise<void> {
  const question = page.locator('#confirm-dialog')
  await expect(question).toContainText(`${family} →`)
  await question.getByRole('button', { name: 'Continue', exact: true }).click()
}

/** File › Save alone: not Save As…, Save as template or Save with note… */
export const SAVE_ITEM = /^Save( (Ctrl\+|⌘)S)?$/

/** File › `name`, or File › `submenu` ▸ `name` (Music's File › Export ▸) */
export async function fileMenuItem(page: Page, name: RegExp, submenu?: RegExp): Promise<void> {
  const frame = await activeEditor(page)
  const trigger = frame.locator('.gladoffice-file-menu-trigger')
  // a notice strip of the opened file (similar fonts) can move File away under the press
  await expect(async () => {
    if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click()
    await expect(trigger).toHaveAttribute('aria-expanded', 'true', { timeout: 3_000 })
  }).toPass({ timeout: EDITOR_OPEN_MS })
  if (submenu) await frame.getByRole('menuitem', { name: submenu }).click()
  await frame.getByRole('menuitem', { name }).click()
}

/**
 * Chooses the File menu row with `data-command="<command>"` once it is enabled. A row that
 * needs the document (Save As, Inspect document…) is disabled while the file still opens, and
 * a notice strip arriving meanwhile can close the menu, so the menu opens again until the dialog
 * the command opens (`opens`) shows. A click can time out after it landed; File is then under
 * the dialog, so a retry looks for the dialog first.
 */
export async function chooseFileCommand(
  frame: EditorRoot,
  command: string,
  opens: Locator,
): Promise<void> {
  const trigger = frame.locator('.gladoffice-file-menu-trigger')
  const row = frame.locator(`[data-command="${command}"]`)
  await expect(async () => {
    if (await opens.isVisible()) return
    if ((await trigger.getAttribute('aria-expanded')) !== 'true')
      await trigger.click({ timeout: 10_000 })
    await expect(row).toBeEnabled({ timeout: 3_000 })
    await row.click({ timeout: 10_000 })
    await expect(opens).toBeVisible({ timeout: 10_000 })
  }).toPass({ timeout: EDITOR_OPEN_MS })
}

/**
 * Waits for the app to replace the HTML's first paint (docs/spec/shell.md, Home › Heading
 * first). Its scripts load at low priority, so right after `page.goto` the page can be the
 * static heading alone: no Home button, no bar, no drop handler. `#panels` is the app's own;
 * a page without the app's root (a site page, about:blank) has nothing to wait for. Loading
 * the app is setup: it stays clear of the short action timeouts some specs set.
 */
export async function appMounted(page: Page): Promise<void> {
  await page
    .locator('#panels, body:not(:has(#app))')
    .first()
    .waitFor({ state: 'attached', timeout: 30_000 })
}

export async function openFile(page: Page, path: string): Promise<void> {
  await appMounted(page)
  const chooser = page.waitForEvent('filechooser')
  const home = page.getByRole('button', { name: 'Open or drop a file', exact: false })
  // #panels can be in place before Home draws its button (Firefox under load): a check made
  // then took the File menu of an editor that was not there and waited out the test
  const editorShown = page.locator(
    '.editor-panel:not([hidden]) .editor-page, .editor-panel:not([hidden]) iframe[data-editor-kind]',
  )
  await home.or(editorShown).first().waitFor()
  const shown = page.locator('.editor-panel:not([hidden])')
  const fromEditor = !(await home.isVisible())
  const from = fromEditor ? await shown.getAttribute('id') : null
  if (fromEditor) await fileMenuItem(page, /^Open…/)
  else await home.click()
  await (await chooser).setFiles(path)
  // from an editor the file opens in a tab of its own; until that tab shows, `editor()` took
  // the editor it was opened from, hidden a moment later, and waited out the test (GitHub's
  // runner, 2026-12-19)
  if (from) await expect(shown).not.toHaveAttribute('id', from, { timeout: EDITOR_OPEN_MS })
}

/**
 * Opens a template card's preview, then Use this template (docs/spec/shell.md,
 * Home › Templates › Cards): the way a template becomes a new design.
 */
export async function useTemplate(card: Locator, options: { timeout?: number } = {}) {
  await card.click(options)
  await card
    .page()
    .locator('.template-preview')
    .getByRole('button', { name: 'Use this template' })
    .click(options)
}

/**
 * The element's box once two reads in a row agree. `mouse.click` and `mouse.move` go to a point
 * and wait for nothing: aimed at a box that still moves (a zoom's last steps, a flight, a notice
 * strip that pushes the page down), they land beside it.
 */
export async function stillBox(
  target: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  let box: Awaited<ReturnType<Locator['boundingBox']>> = null
  await expect
    .poll(async () => {
      const last = JSON.stringify(box)
      box = await target.boundingBox()
      return box !== null && JSON.stringify(box) === last
    })
    .toBe(true)
  return box!
}

/**
 * One animation frame of the element's page. The image editor's history and layers show a change
 * at once and its canvas draws it on the next frame, so pixels read once wait for that frame.
 */
export const nextFrame = (target: Locator): Promise<void> =>
  target.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => done())))

export type IslandKind = Exclude<Kind, PageKind>
/**
 * A Home create card's accessible name by its action ("New Doc"): the name starts with what the
 * card shows and ends with the action (docs/spec/accessibility.md, Label in name). Chinese and
 * Japanese put a full-width colon (U+FF1A) with no space before the action.
 */
export function homeCardName(action: string): RegExp {
  return new RegExp(`(?:: |：)${action.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)
}

/**
 * How long an editor may take to open: a wait, not a budget (docs/testing/e2e.md, Timing in
 * tests). On a machine busy with builds and other runs, first opens passed the expect
 * default of 30 s and opened at once alone (2026-12-14).
 */
const EDITOR_OPEN_MS = 120_000

/**
 * The editor tab in front when a file was dropped: the file opens in a tab of its own, and
 * until that tab showed, `editor()` took the old one, hidden a moment later, and waited out
 * the test (GitHub's runner, 2026-12-22).
 */
const droppedOn = new WeakMap<Page, string>()

export async function editor(page: Page, kind: PageKind): Promise<Locator>
export async function editor(page: Page, kind: IslandKind): Promise<FrameLocator>
export async function editor(page: Page, kind: Kind): Promise<EditorRoot>
export async function editor(page: Page, kind: Kind): Promise<EditorRoot> {
  const host = pageKinds.includes(kind) ? '.editor-page' : 'iframe'
  // the active tab's editor: earlier tabs keep their frames, and the newest frame is not
  // always the last in the page (WebKit; a restored tab's editor can also mount after a newer
  // one), so `.last()` could pick a hidden one. The root is pinned to that tab's panel by its
  // id, so it still finds the editor after the test goes Home or to another tab.
  const active = page.locator('.editor-panel:not([hidden])')
  const open = { timeout: EDITOR_OPEN_MS }
  const from = droppedOn.get(page)
  if (from) await expect(active).not.toHaveAttribute('id', from, open)
  droppedOn.delete(page)
  await expect(active.locator(`${host}[data-editor-kind="${kind}"]`)).toBeVisible(open)
  await expect(active.locator('.editor-loading')).toHaveCount(0, open)
  const panel = `[id="${await active.getAttribute('id')}"]`
  const frame = pageKinds.includes(kind)
    ? page.locator(`${panel} .editor-page[data-editor-kind="${kind}"]`)
    : page.frameLocator(`${panel} iframe[data-editor-kind="${kind}"]`)
  await expect(frame.locator('.gladoffice-file-menu-trigger')).toBeVisible(open)
  await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveAttribute(
    'title',
    /Opening…/,
    open,
  )
  // while a workbook opens, its message covers the inert frame, whose File button counts as
  // visible all the same: a focus() there does nothing and a key is lost (spreadsheet.md)
  if (kind === 'sheets')
    await expect(frame.locator('main.app-shell')).toHaveAttribute('aria-busy', 'false', open)
  // a new image opens with its start card (docs/spec/image-editor.md, Start card): Start
  // drawing at the card's own size (1200 × 800, white) leaves the picture as it was and
  // keeps the card's controls from catching the specs' presses on the canvas
  if (
    kind === 'image' &&
    (await (frame as Locator).locator('[data-image-editor][data-pe-starting]').count())
  ) {
    const draw = (frame as Locator).locator('[data-pe-start-draw]')
    await expect(draw).toBeVisible()
    await draw.click()
    await expect(draw).toHaveCount(0)
  }
  // a new song opens with its card (docs/spec/music/editor.md, New song), which holds the
  // focus and covers the staff; its × leaves the starter as it was
  if (kind === 'music') {
    const card = (frame as Locator).locator('.music-new-song')
    if (await card.count()) {
      await card.locator('[data-close]').click()
      await expect(card).toHaveCount(0)
    }
  }
  return frame
}

/**
 * The image editor takes a press only once the chosen tool's code has loaded
 * (docs/spec/image-editor.md, Busy): on a slow runner a press right after the choice is refused.
 */
export async function imageToolReady(root: Locator, tool: string): Promise<void> {
  await expect(root.locator('[data-pe-group][aria-pressed="true"]')).toHaveAttribute(
    'data-pe-tool',
    tool,
  )
  await expect(root.locator('[data-pe-canvas]')).not.toHaveAttribute('aria-busy', 'true')
}

/** An image editor tool from its group's flyout (opened with a right-click). */
export async function chooseImageTool(root: Locator, group: string, tool: string): Promise<void> {
  await root.locator(`[data-pe-group="${group}"]`).click({ button: 'right' })
  await root.locator(`[data-pe-flyout-tool="${tool}"]`).click()
  await imageToolReady(root, tool)
}

/**
 * An element's box in a music score. The status line follows an edit at once, but the score
 * redraws its systems in the frames after it (ScoreView: one per frame), and a redraw can detach
 * the element between Playwright finding it and measuring it, which gives no box: measure the
 * redrawn one then.
 */
export async function measure(target: Locator) {
  let box: Awaited<ReturnType<Locator['boundingBox']>> = null
  await expect(async () => {
    box = await target.boundingBox()
    expect(box).not.toBeNull()
  }).toPass()
  return box!
}

/**
 * A long list is the shared menu (MenuSelect; docs/spec/shell.md, UI consistency): the
 * first menu inside `root` picks the entry whose value is `value`.
 */
export async function pickMenu(root: Locator, value: string): Promise<void> {
  await root.locator('.menu-select > button').first().click()
  await root.locator(`.menu-select-drop [role="option"][data-value="${value}"]`).click()
}

/** The entries of the first shared menu inside `root`, opened and closed again. */
export async function menuEntries(root: Locator): Promise<{ value: string; label: string }[]> {
  const trigger = root.locator('.menu-select > button').first()
  await trigger.click()
  const options = root.locator('.menu-select-drop [role="option"]')
  await options.first().waitFor()
  const entries = await options.evaluateAll((all) =>
    all.map((option) => ({
      value: (option as HTMLElement).dataset.value!,
      label: option.textContent!.trim(),
    })),
  )
  await trigger.click()
  return entries
}

/** Whether Save As first shows the type chooser (several formats) or just downloads. */
export const chooserOrDownload = (chooser: Locator, next: Promise<Download>) =>
  Promise.race([
    next.then(() => 'download' as const),
    chooser.waitFor({ state: 'visible' }).then(
      () => 'chooser' as const,
      () => 'download' as const,
    ),
  ])

/**
 * Save of the Save As dialog. Its "Embed fonts" row can come between the press and the release
 * and move the button away from under a test's pointer, so a press that closed nothing is repeated.
 */
export async function pressSave(chooser: Locator): Promise<void> {
  await expect(async () => {
    if (await chooser.isVisible())
      await chooser.getByRole('button', { name: 'Save', exact: true }).click({ timeout: 5_000 })
    await expect(chooser).toBeHidden({ timeout: 2_000 })
  }).toPass({ timeout: 60_000 })
}

/**
 * Save As by download. An editor that writes several formats first asks for the type
 * (docs/spec/shell.md, Save as type): `format` picks one, else the current one is kept.
 */
export async function saveDownload(
  page: Page,
  testInfo: TestInfo,
  filename: string,
  format?: string,
  /** Audio's Save As MP3 or Ogg Opus: the bitrate to choose, kbit/s (else the one shown) */
  bitrate?: number,
  /** the Image tab's save options card, or the Video viewer's GIF options: what to set before OK */
  choose?: (card: Locator) => Promise<void>,
): Promise<{ path: string; bytes: Buffer; download: Download }> {
  const next = page.waitForEvent('download')
  await fileMenuItem(page, /^Save As…/)
  const chooser = page.locator('#save-format-dialog')
  if ((await chooserOrDownload(chooser, next)) === 'chooser') {
    if (format) await pickMenu(chooser, format)
    await pressSave(chooser)
    // the Image tab asks for the quality of a JPEG, WebP or AVIF before writing it
    // (docs/spec/image-editor.md, Full image editor → Formats): OK keeps the value shown;
    // the Audio tab asks the bitrate of an MP3 or Ogg Opus (docs/spec/audio.md, Formats);
    // the Video viewer the width and frame rate of a GIF (docs/spec/viewers.md, Video)
    const quality = page.locator('[data-pe-quality-ok]')
    const rate = page.locator('[data-au-bitrate-save]')
    const gif = page.locator('[data-vv-gif-save]')
    const shown = (dialog: typeof quality, name: 'quality' | 'bitrate' | 'gif') =>
      dialog.waitFor({ state: 'visible' }).then(
        () => name,
        () => 'download' as const,
      )
    const first = await Promise.race([
      next.then(() => 'download' as const),
      shown(quality, 'quality'),
      shown(rate, 'bitrate'),
      shown(gif, 'gif'),
    ])
    if (first === 'quality') {
      await choose?.(page.locator('[data-pe-save-options]'))
      await quality.click()
    }
    if (first === 'gif') {
      await choose?.(page.locator('[data-vv-gif]'))
      await gif.click()
    }
    if (first === 'bitrate') {
      if (bitrate) {
        // the shared Select: open its list, click the rate's row
        await page.locator('.au-dialog [role="combobox"]').click()
        await page.locator(`.au-dialog [role="option"][data-value="${bitrate}"]`).click()
      }
      await rate.click()
    }
  } else if (format) throw new Error(`Save As offered no type to choose ${format}`)
  const download = await next
  const path = testInfo.outputPath(filename)
  await download.saveAs(path)
  expect(await download.failure()).toBeNull()
  await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveAttribute('title', /Saving…/)
  return { path, bytes: await readFile(path), download }
}

/**
 * The office converter's manifest when this build carries it (GLADOFFICE_CONVERT_DIR), else
 * null: a build without it lists no modules (docs/spec/architecture.md, Deploying the
 * converter), and a static host may answer a missing file with the app shell (non-JSON).
 * Asked through `request`, a test can skip before it loads the app: Chromium crashes when a
 * context closes while the app's service worker is still installing (docs/testing/e2e.md,
 * Chromium service-worker crash). The release suites' build carries it, so there a build
 * without it fails instead of skipping the converter's tests.
 */
export async function converterManifest(
  from: Page | APIRequestContext,
): Promise<{ modules: Record<string, string> } | null> {
  const manifest = await readConverterManifest(from)
  if (!manifest && process.env.CI && process.env.GLADOFFICE_E2E_SET === 'full')
    throw new Error("The release suite's build has no office converter (GLADOFFICE_CONVERT_DIR)")
  return manifest
}

async function readConverterManifest(
  from: Page | APIRequestContext,
): Promise<{ modules: Record<string, string> } | null> {
  const text =
    'evaluate' in from
      ? await from.evaluate(async () => {
          const response = await fetch('convert/manifest.json')
          return response.ok ? response.text() : null
        })
      : await from
          .get('/convert/manifest.json')
          .then((response) => (response.ok() ? response.text() : null))
  if (text === null) return null
  try {
    const manifest = JSON.parse(text) as { modules?: Record<string, string> }
    return Object.keys(manifest.modules ?? {}).length
      ? (manifest as { modules: Record<string, string> })
      : null
  } catch {
    return null
  }
}

/** Whether Docs can convert here, as `available()` decides: deployed and isolated. */
export async function converterAvailable(page: Page): Promise<boolean> {
  return !!(await converterManifest(page)) && (await page.evaluate(() => crossOriginIsolated))
}

/** Close the active tab; returns once it is gone or a close dialog asks about it. */
export async function closeActive(page: Page): Promise<void> {
  const tabs = page.locator('.tab')
  const before = await tabs.count()
  await page.locator('.tab[aria-selected="true"] .tab-close').click()
  await expect
    .poll(async () => (await tabs.count()) < before || (await page.getByRole('dialog').count()) > 0)
    .toBe(true)
}

export async function dropFile(
  page: Page,
  name: string,
  bytes: Uint8Array,
  mimeType: string,
): Promise<void> {
  // a drop on the first paint is lost: the app's drop handler is not there yet
  await appMounted(page)
  const data = await page.evaluateHandle(
    ({ name, bytes, mimeType }) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([new Uint8Array(bytes)], name, { type: mimeType }))
      return transfer
    },
    { name, bytes: [...bytes], mimeType },
  )
  const from = await page
    .locator('.editor-panel:not([hidden])')
    .evaluateAll((panels) => panels[0]?.id)
  if (from) droppedOn.set(page, from)
  // Opening the file is setup, not the behaviour under test: keep it clear of the short
  // action timeouts some specs set (Firefox answers the drop late on a busy machine).
  await page.dispatchEvent('body', 'drop', { dataTransfer: data }, { timeout: 30_000 })
  await data.dispose()
}

/** A file dragged from the system and dropped on `target`, at the end of its line. */
export async function dropOn(
  target: Locator,
  name: string,
  type: string,
  bytes: Buffer,
): Promise<void> {
  await target.evaluate(
    (element, { name, type, bytes }) => {
      const data = new DataTransfer()
      data.items.add(new File([new Uint8Array(bytes)], name, { type }))
      const box = element.getBoundingClientRect()
      const at = { clientX: box.right - 4, clientY: box.y + box.height / 2 }
      for (const kind of ['dragenter', 'dragover', 'drop'])
        element.dispatchEvent(
          new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: data, ...at }),
        )
    },
    { name, type, bytes: [...bytes] },
  )
}

export async function dropTextPicture(target: Locator, text: string): Promise<void> {
  await target.evaluate(async (element, text) => {
    const c = new OffscreenCanvas(480, 120)
    const g = c.getContext('2d')!
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, 480, 120)
    g.fillStyle = '#000000'
    g.font = '40px sans-serif'
    g.textBaseline = 'middle'
    g.fillText(text, 24, 60)
    const blob = await c.convertToBlob({ type: 'image/png' })
    const data = new DataTransfer()
    data.items.add(new File([blob], 'words.png', { type: 'image/png' }))
    const box = element.getBoundingClientRect()
    const at = { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 }
    for (const kind of ['dragover', 'drop'])
      element.dispatchEvent(
        new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: data, ...at }),
      )
  }, text)
}

/**
 * Insert › Shapes in a presentation: pick the shape (it is armed, as in PowerPoint), then
 * click the slide at `at` (fractions of the slide) to place it at the default size.
 */
export async function insertSlideShape(
  frame: FrameLocator,
  shapeId: string,
  at: { x: number; y: number } = { x: 0.3, y: 0.3 },
): Promise<void> {
  await frame.locator(`[data-shape="${shapeId}"]`).first().click()
  const slide = frame.locator('[data-artboard-page]:not([data-page-thumb] *)').first()
  const box = (await slide.boundingBox())!
  await slide.click({ position: { x: box.width * at.x, y: box.height * at.y }, force: true })
}

/**
 * A deck's Presenter view: a row of the Present split button's menu
 * (docs/spec/editors/design-slide-tools.md, Present button and its menu).
 */
export async function openPresenterView(frame: FrameLocator): Promise<void> {
  await frame.locator('[data-show-menu-button]').click()
  await frame.locator('[data-start-show] [data-command="toolbar.top.Presenter view"]').click()
}

/**
 * Escape in the presenter window ends the show: the window closes on the key's way down, so
 * the key's release can find no page (build-25 run). Only a window still open is a failure;
 * the caller checks that it closed.
 */
export async function endShowFromPresenter(popup: Page): Promise<void> {
  await popup
    .locator('[data-presenter]')
    .press('Escape')
    .catch((error: unknown) => {
      if (!popup.isClosed()) throw error
    })
}

/** A tab of the stored session, as the next window restores it (shell.session). */
interface SavedTab {
  kind: string
  title: string
  dirty: boolean
}

/**
 * The stored session (shell.session): the tabs the next window restores and the active
 * one. A new document joins it only once its first recovery copy exists, so a reload
 * meant to bring a tab back waits for it here first.
 */
export async function savedSession(page: Page): Promise<{ tabs: SavedTab[]; active?: string }> {
  return page.evaluate(
    () =>
      new Promise<{ tabs: SavedTab[]; active?: string }>((resolve, reject) => {
        const open = indexedDB.open('gladoffice-browser-v1')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const read = db.transaction('settings').objectStore('settings').get('shell.session')
          read.onerror = () => {
            db.close()
            reject(read.error)
          }
          read.onsuccess = () => {
            db.close()
            const value = read.result?.value
            resolve({ tabs: value?.tabs ?? [], active: value?.active })
          }
        }
      }),
  )
}

/** The recovery copy the shell stored for a file name, as bytes; null when none. */
export async function recoveryBytes(page: Page, name: string): Promise<Uint8Array | null> {
  const bytes = await page.evaluate(
    (name) =>
      new Promise<number[] | null>((resolve) => {
        const open = indexedDB.open('gladoffice-browser-v1')
        open.onerror = () => resolve(null)
        open.onsuccess = () => {
          const db = open.result
          if (!db.objectStoreNames.contains('autosaves')) {
            db.close()
            return resolve(null)
          }
          const read = db.transaction('autosaves').objectStore('autosaves').getAll()
          read.onsuccess = () => {
            const file = read.result.find((entry: { name: string }) => entry.name === name)
            db.close()
            resolve(file ? Array.from(file.bytes as Uint8Array) : null)
          }
          read.onerror = () => {
            db.close()
            resolve(null)
          }
        }
      }),
    name,
  )
  return bytes && Uint8Array.from(bytes)
}

/**
 * Sets the test's colour scheme on the page itself, after a first load. Playwright's
 * Firefox drops a context's emulated colour scheme when the site's COOP header moves
 * that load into a new browsing context group; a page-level one survives navigation.
 */
export async function keepColorScheme(
  page: Page,
  colorScheme: 'light' | 'dark' | 'no-preference' | null,
): Promise<void> {
  if (page.url() === 'about:blank') await page.goto('/')
  await page.emulateMedia({ colorScheme })
}

/**
 * The template library over an artboard editor (Design, Slides, Website & App, Video), opened
 * with the rail's Templates button (phones: the bottom tab); docs/spec/editors/design.md,
 * Template library in the editor. It loads on first use, so the press is repeated until it
 * shows.
 */
export async function openEditorTemplateLibrary(frame: FrameLocator): Promise<Locator> {
  const library = frame.locator('[data-template-library]')
  await expect(async () => {
    if (!(await library.isVisible()))
      await frame.locator('[data-command="panel.tab.templates"]:visible').first().click()
    await expect(library).toBeVisible({ timeout: 5000 })
  }).toPass({ timeout: 60_000 })
  return library
}

/**
 * The editor library's card for the template whose name starts with `name` (searched for), or
 * its first card when no name is given.
 */
async function editorTemplateCard(library: Locator, name?: string): Promise<Locator> {
  if (name) await library.locator('[data-gallery-search]').fill(name)
  const cards = library.getByTestId('template-card')
  const card = (name ? cards.and(library.locator(`[title^="${name}"]`)) : cards).first()
  await expect(card).toBeVisible({ timeout: 60_000 })
  return card
}

/** The card's preview page in the editor's library (its choices and page buttons). */
export async function previewEditorTemplate(library: Locator, name?: string): Promise<Locator> {
  await (await editorTemplateCard(library, name)).click()
  const preview = library.locator('.template-preview')
  await expect(preview).toBeVisible()
  return preview
}

/**
 * One of the preview's choices (`use` for an empty document; keep, keep-page, page, add,
 * design or new otherwise), once the template has loaded; the library closes after it.
 */
export async function chooseEditorTemplate(library: Locator, choice: string): Promise<void> {
  const button = library.locator(`[data-template-choice="${choice}"]`)
  await expect(button).toBeEnabled({ timeout: 30_000 })
  await button.click()
  await expect(library).toBeHidden({ timeout: 30_000 })
}
