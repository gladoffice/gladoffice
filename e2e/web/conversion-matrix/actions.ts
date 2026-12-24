// SPDX-License-Identifier: Apache-2.0
// The user's ways to convert a file, for the conversion matrix (e2e/web/
// conversion-matrix.spec.ts): open it (drop, or File › Open with), then File › Save As ›
// Save as type, a File › Export item, the Slides/Design Export dialog, the PDF ribbon or
// Home › Combine. Each returns the paths of the files the browser downloaded.
import { readFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { expect, type FrameLocator, type Locator, type Page, type TestInfo } from '@playwright/test'
import { dropFile, pickMenu, repoRoot } from '../helpers'

/** a converter's first run downloads its module (tens of MB) and compiles it */
const SLOW = 240_000

export type Kind = 'docs' | 'sheets' | 'slides' | 'design' | 'pdf' | 'code' | 'ebook' | 'subtitles'
type Root = FrameLocator | Locator

/** a repository file; the office section's own fixtures are under e2e/fixtures/conversion-matrix/office */
export const repo = (path: string) => resolve(repoRoot, path)
export const fixture = (name: string) => repo(join('e2e/fixtures/conversion-matrix/office', name))

const MIME: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  odt: 'application/vnd.oasis.opendocument.text',
  rtf: 'application/rtf',
  md: 'text/markdown',
  html: 'text/html',
  txt: 'text/plain',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  json: 'application/json',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ppt: 'application/vnd.ms-powerpoint',
  odp: 'application/vnd.oasis.opendocument.presentation',
  glad: 'application/vnd.gladoffice.design+zip',
  pdf: 'application/pdf',
  yaml: 'application/yaml',
  toml: 'application/toml',
  xml: 'application/xml',
  srt: 'application/x-subrip',
  vtt: 'text/vtt',
  epub: 'application/epub+zip',
}
const extension = (name: string) => name.split('.').pop()!.toLowerCase()

const panel = (page: Page) => page.locator('.editor-panel:not([hidden])')

/** The active tab's editor once it has opened, however long a conversion takes. */
export async function editorOf(page: Page, kind: Kind): Promise<Root> {
  const root: Root =
    kind === 'code' || kind === 'ebook' || kind === 'subtitles'
      ? panel(page).locator(`.editor-page[data-editor-kind="${kind}"]`)
      : page.frameLocator(`iframe[data-editor-kind="${kind}"]`).last()
  await expect(panel(page).locator('.editor-loading')).toHaveCount(0, { timeout: SLOW })
  const error = panel(page).locator('.editor-error')
  await expect(root.locator('.gladoffice-file-menu-trigger').or(error).first()).toBeVisible({
    timeout: SLOW,
  })
  if (await error.isVisible()) throw new Error(`the file did not open: ${await error.innerText()}`)
  await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveAttribute(
    'title',
    /Opening…/,
    { timeout: SLOW },
  )
  return root
}

/** Drop a file on the page, as a user drops one from the desktop. */
async function drop(page: Page, path: string, name = basename(path)) {
  await dropFile(
    page,
    name,
    readFileSync(path),
    MIME[extension(name)] ?? 'application/octet-stream',
  )
}

export async function open(page: Page, path: string, kind: Kind, name?: string): Promise<Root> {
  await drop(page, path, name)
  return editorOf(page, kind)
}

/** Open in the format's default editor, then File › Open with ‹label›. */
export async function openWith(
  page: Page,
  path: string,
  from: Kind,
  label: string,
  kind: Kind,
): Promise<Root> {
  const first = await open(page, path, from)
  await first.locator('.gladoffice-file-menu-trigger').click()
  await first.getByRole('menuitem', { name: 'Open with' }).click()
  await first.getByRole('menuitemcheckbox', { name: label }).click()
  return editorOf(page, kind)
}

export async function fileMenu(root: Root, item: RegExp | string, sub?: string) {
  await root.locator('.gladoffice-file-menu-trigger').click()
  const name = (text: RegExp | string) =>
    typeof text === 'string' ? { name: text, exact: true } : { name: text }
  await root.getByRole('menuitem', name(item)).first().click()
  if (sub) await root.getByRole('menuitem', name(sub)).first().click()
}

/**
 * The files `action` downloads. The questions a user answers on the way are answered as
 * the user would: the shell's "continue" after slow work, a picture's quality, Sheets'
 * "keeps only the active sheet" warning (keep the format). A failure notice or status
 * line ends the wait with its text.
 */
export async function downloads(
  page: Page,
  info: TestInfo,
  root: Root,
  action: () => Promise<unknown>,
  count = 1,
): Promise<string[]> {
  const files: string[] = []
  let done = false
  const all = (async () => {
    for (let i = 0; i < count; i++) {
      const download = await page.waitForEvent('download', { timeout: SLOW })
      const path = info.outputPath(download.suggestedFilename())
      await download.saveAs(path)
      expect(await download.failure()).toBeNull()
      files.push(path)
    }
  })().finally(() => (done = true))
  all.catch(() => {})
  await action()
  const answers = [
    page.locator('#continue-save'),
    page.locator('[data-pe-quality-ok]'),
    // what a subtitle format cannot hold (docs/spec/subtitles.md, 9)
    page.locator('[data-su-dialog="losses"] [data-su-action]'),
    // the Video viewer's GIF width and frame rate (viewers.md, Video): the start values
    page.locator('[data-vv-gif-save]'),
    root.getByRole('dialog').getByRole('button', { name: /^Save as (CSV|TSV|JSON)$/ }),
  ]
  while (!done) {
    for (const answer of answers)
      if (
        await answer
          .first()
          .isVisible()
          .catch(() => false)
      )
        await answer
          .first()
          .click()
          .catch(() => {})
    const alert = page.locator('#notices [role="alert"]')
    if (
      await alert
        .first()
        .isVisible()
        .catch(() => false)
    )
      throw new Error(`notice: ${(await alert.allInnerTexts()).join(' | ')}`)
    const status = root.locator('.status-msg', { hasText: /failed|cannot|could not/i })
    if (
      await status
        .first()
        .isVisible()
        .catch(() => false)
    )
      throw new Error(`status: ${await status.first().innerText()}`)
    const error = root.getByTestId('error-dialog')
    if (await error.isVisible().catch(() => false))
      throw new Error(`error: ${await error.innerText()}`)
    await page.waitForTimeout(300)
  }
  await all
  return files
}

/** File › Save As…, Save as type ‹format›, Save. */
export async function saveAs(page: Page, info: TestInfo, root: Root, format: string) {
  return downloads(page, info, root, async () => {
    await fileMenu(root, /^Save As…/)
    const chooser = page.locator('#save-format-dialog')
    await expect(chooser).toBeVisible()
    await pickMenu(chooser, format)
    await chooser.getByRole('button', { name: 'Save', exact: true }).click()
  })
}

/** The Slides and Design Export dialog: the format, every page or not, Export. */
export async function exportDialog(
  page: Page,
  info: TestInfo,
  root: Root,
  title: string,
  allPages = false,
) {
  return downloads(page, info, root, async () => {
    await fileMenu(root, /^Export /)
    const dialog = root.getByRole('dialog', { name: 'Export', exact: true })
    await dialog.getByTitle(`Export as ${title}`, { exact: true }).click()
    if (allPages) await dialog.getByRole('button', { name: /^All \(\d+\)$/ }).click()
    if (title === 'Video') {
      const mp4 = dialog.getByRole('button', { name: /^MP4/ })
      if (await mp4.count()) await mp4.first().click()
      const small = dialog.getByRole('button', { name: '720p', exact: true })
      if (await small.count()) await small.click()
    }
    await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  })
}

/** A PDF ribbon command on the Convert or Pages tab (and its dialog's button, if any). */
export async function pdfCommand(
  page: Page,
  info: TestInfo,
  root: Root,
  tab: 'convert' | 'pages',
  command: string,
  submit?: string,
) {
  await root.getByTestId(`tab-${tab}`).click()
  return downloads(page, info, root, async () => {
    await root
      .getByTestId(command)
      .or(root.getByRole('button', { name: command, exact: true }))
      .first()
      .click()
    if (submit)
      await root
        .getByTestId(submit)
        .or(root.getByRole('button', { name: submit, exact: true }))
        .first()
        .click()
  })
}

/**
 * PDF Home › Combine: `files` added (after `base`'s own pages when `keepBase`), Create,
 * then the new PDF saved.
 */
export async function combine(
  page: Page,
  info: TestInfo,
  files: string[],
  keepBase = false,
  base = repo('e2e/web/fixtures/pdf/sample.pdf'),
): Promise<string[]> {
  const original = await open(page, base, 'pdf')
  await original.getByTestId('home-combine').click()
  const dialog = original.getByTestId('add-files-dialog')
  await expect(dialog.getByTestId('add-files-row')).toHaveCount(1)
  if (!keepBase) await dialog.getByTestId('add-files-remove').click()
  const chooser = page.waitForEvent('filechooser')
  await dialog.getByTestId('add-files-choose').click()
  await (await chooser).setFiles(files)
  const failed = original.getByTestId('error-dialog')
  const rows = dialog.getByTestId('add-files-row')
  await expect(
    rows
      .nth(files.length - (keepBase ? 0 : 1))
      .or(failed)
      .first(),
  ).toBeVisible({
    timeout: SLOW,
  })
  if (await failed.isVisible()) throw new Error(`error: ${await failed.innerText()}`)
  const before = await panel(page).getAttribute('id')
  await dialog.getByTestId('add-files-submit').click()
  // the new PDF opens in a tab of its own; until it shows, everything below is true of this one
  // (a picture the browser cannot decode may say so only now)
  await expect
    .poll(
      async () => (await failed.isVisible()) || (await panel(page).getAttribute('id')) !== before,
      {
        timeout: SLOW,
      },
    )
    .toBe(true)
  if (await failed.isVisible()) throw new Error(`error: ${await failed.innerText()}`)
  await expect(panel(page).locator('.editor-loading')).toHaveCount(0, { timeout: SLOW })
  const made = page.frameLocator('.editor-panel:not([hidden]) iframe').last()
  const madeFailed = made.getByTestId('error-dialog')
  await expect(
    made.getByTestId('page-0').locator('canvas').first().or(madeFailed).first(),
  ).toBeVisible({
    timeout: SLOW,
  })
  await expect(made.getByTestId('busy')).toBeHidden({ timeout: SLOW })
  if (await madeFailed.isVisible()) throw new Error(`error: ${await madeFailed.innerText()}`)
  // the PDF editor writes only PDF: Save As goes straight to the file
  return downloads(page, info, made, () => fileMenu(made, /^Save As…/))
}

/** Open an output again in the app: it opens, and shows `text` where given. */
export async function reopen(page: Page, path: string, kind: Kind, text?: string) {
  const root = await open(page, path, kind)
  if (!text) return
  const shown =
    kind === 'docs'
      ? root.locator('.editor-scroll .tiptap').first()
      : kind === 'slides' || kind === 'design'
        ? root.locator('[data-artboard-page]:not([data-page-thumb] *)').first()
        : kind === 'code'
          ? root.locator('.cm-content').first()
          : root.locator('body')
  await expect(shown).toContainText(text, { timeout: SLOW })
}
