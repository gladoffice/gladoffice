// SPDX-License-Identifier: Apache-2.0
// Docs writes every picture into EPUB, Markdown and Web Page: block pictures, pictures
// inline in a line of text and pictures in table cells (docs/spec/docs-format-entry.md,
// Save as type; docs/spec/viewers.md, Docs and Markdown export to EPUB). Each output is
// counted, and the Markdown and HTML are opened again and counted in the editor.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import JSZip from 'jszip'
import { dropFile, editor, fallbackFileApis, repoRoot, saveDownload } from './helpers'

test.slow()

const FIXTURE = '06-images-inline.docx'
// three block pictures, three inline in a sentence, two in table cells
const PICTURES = 8

/** What the test reads of the editor's document: a picture's file is not in the page's markup. */
interface PmDoc {
  descendants(
    visit: (node: {
      text?: string
      marks: { type: { name: string }; attrs: { source: { alt: string; src: string } } }[]
    }) => void,
  ): void
}

async function openFixture(page: Page): Promise<FrameLocator> {
  await dropFile(
    page,
    FIXTURE,
    await readFile(resolve(repoRoot, 'fixtures/docs', FIXTURE)),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.editor-scroll .tiptap')).toContainText('Inline Pictures')
  return frame
}

const editorPictures = (frame: FrameLocator) =>
  // pictures with their bytes (ProseMirror's own separator images have no src)
  frame.locator('.editor-scroll .tiptap img[src^="data:image/"]')

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('Docs Export EPUB writes every picture of the document', async ({ page }) => {
  const frame = await openFixture(page)
  await expect(editorPictures(frame)).toHaveCount(PICTURES)
  const next = page.waitForEvent('download', { timeout: 150_000 })
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: 'Export', exact: true }).click()
  await frame.getByRole('menuitem', { name: 'EPUB (.epub)', exact: true }).click()
  const download = await next
  const zip = await JSZip.loadAsync(await readFile((await download.path())!))
  const opf = await zip.file(/\.opf$/)[0]!.async('string')
  const images = [...opf.matchAll(/<item [^>]*media-type="image\/[^"]+"[^>]*>/g)]
  expect(images).toHaveLength(PICTURES)
  let shown = 0
  for (const chapter of zip.file(/\.xhtml$/)) {
    const xhtml = await chapter.async('string')
    for (const [, src] of xhtml.matchAll(/<img [^>]*src="([^"]+)"/g)) {
      // each picture is a file of the book, not a URL
      expect(zip.file(`OEBPS/${src}`), src).not.toBeNull()
      shown += 1
    }
  }
  expect(shown).toBe(PICTURES)
})

for (const format of ['md', 'html'] as const)
  test(`Docs Save As ${format === 'md' ? 'Markdown' : 'Web Page'} keeps every picture and opens with all of them`, async ({
    page,
  }, testInfo) => {
    const frame = await openFixture(page)
    await expect(editorPictures(frame)).toHaveCount(PICTURES)
    const inCells = await frame
      .locator('.editor-scroll .tiptap :is(td, th) img[src^="data:image/"]')
      .evaluateAll((all) => (all as HTMLImageElement[]).map(({ alt, src }) => ({ alt, src })))
    expect(inCells.map(({ alt }) => alt)).toEqual([
      'Site manager',
      'Logo with transparent background',
    ])
    expect(inCells[0]!.src).not.toBe(inCells[1]!.src)
    const { bytes } = await saveDownload(page, testInfo, `Pictures.${format}`, format)
    const text = bytes.toString('utf8')
    const written =
      format === 'md'
        ? [...text.matchAll(/!\[[^\]]*\]\((data:image\/[^)\s]+)\)/g)].length
        : [...text.matchAll(/<img [^>]*src="data:image\//g)].length
    expect(written).toBe(PICTURES)
    // a lossy Save As writes a copy and the tab keeps its document (docs-format-entry.md);
    // the copy opened in Docs shows every picture again
    await expect(page.locator('.tab[aria-selected="true"]')).toHaveAttribute('title', /\.docx/)
    const mime = format === 'md' ? 'text/markdown' : 'text/html'
    await dropFile(page, `Pictures.${format}`, bytes, mime)
    const code = await editor(page, 'code')
    await code.locator('.gladoffice-file-menu-trigger').click()
    await code.getByRole('menuitem', { name: 'Open with' }).click()
    await code.getByRole('menuitemcheckbox', { name: 'Document' }).click()
    const reopened = await editor(page, 'docs')
    await expect(reopened.locator('.editor-scroll .tiptap')).toContainText('Inline Pictures')
    // a Markdown session shows a picture in a table cell as its marked placeholder with its
    // alternative text, which keeps the picture in the file (docs/spec/docs-markdown-ui.md); the others are shown
    await expect(editorPictures(reopened)).toHaveCount(PICTURES - 2)
    const cellPictures = await reopened
      .locator('.editor-scroll .tiptap')
      .first()
      .evaluate((element) => {
        const found: { text?: string; alt: string; src: string }[] = []
        const { doc } = (element as unknown as { editor: { state: { doc: PmDoc } } }).editor.state
        doc.descendants(({ text, marks }) => {
          const image = marks.find(({ type }) => type.name === 'markdownImage')
          if (image) found.push({ text, ...image.attrs.source })
        })
        return found
      })
    expect(cellPictures.map(({ text, alt, src }) => ({ text, alt, src }))).toEqual(
      inCells.map(({ alt, src }) => ({ text: `[${alt}]`, alt, src })),
    )
  })
