// SPDX-License-Identifier: Apache-2.0
// Panels, dialogs and tools that only show after a click or with some content, each checked on its
// own (docs/spec/accessibility.md, Automated scan): axe-core, contrast in both themes, a name and
// a visible focus at every Tab stop, and its reach at 200 % zoom. Part of `bun run check:a11y`.
import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { newScore, serializeText } from '@gladoffice/music-core'
import { createDocument, createImage, createText } from '../../packages/artboard/src/utils/factory'
import { writeWav } from '../../packages/audio-core/src/wav'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { fakeContent, GITHUB_TOKEN } from '../../packages/site-content/tests/fake-content'
import { configureProvider } from '../web/agent-helpers'
import { openRibbonTab } from '../web/docs-ribbon-helpers'
import { GLAD_MIME, gladBytes } from '../web/glad-file'
import {
  chooseFileCommand,
  dropFile,
  editor,
  fallbackFileApis,
  featureSvg,
  featureVideo,
  fileMenuItem,
  openFile,
  repoRoot,
} from '../web/helpers'
import { cell, openSheet } from '../web/sheets-helpers'
import { ribbonControl, select } from '../web/sheets-nightly-helpers'
import { checkPart } from './app'

const samples = resolve(repoRoot, 'e2e/fixtures/conversion-matrix')
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

// what the tests answer themselves must not go to the service worker
test.use({ serviceWorkers: 'block' })
test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.setViewportSize({ width: 1280, height: 800 })
})

/** a deck, design, website or video in the editor */
async function artboard(page: Page, kind: 'deck' | 'design' | 'site' | 'video') {
  const doc = createDocument({ name: 'Parts', width: 1280, height: 720 })
  doc.kind = kind
  const png =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  doc.pages[0]!.elements = [
    createText({ id: 'pale', text: 'Pale words', x: 60, y: 500, width: 900, color: '#dddddd' }),
    { ...createImage({ src: png, x: 60, y: 60, width: 400, height: 300 }), id: 'picture' },
  ]
  await page.goto('./')
  await dropFile(page, 'Parts.glad', gladBytes(doc), GLAD_MIME)
  return editor(page, kind === 'deck' ? 'slides' : 'design')
}
const pick = (frame: FrameLocator, id: string) =>
  frame.locator(`.artboard-viewport [data-el-id="${id}"]`).first().click()

/** Escape closes a dialog, and the focus is on a control again */
async function closes(page: Page, part: Locator) {
  await page.keyboard.press('Escape')
  await expect(part).toBeHidden()
  await expect
    .poll(() =>
      page.evaluate(() => {
        let active = document.activeElement
        while (active instanceof HTMLIFrameElement && active.contentDocument)
          active = active.contentDocument.activeElement
        return active?.tagName
      }),
    )
    .not.toBe('BODY')
}

test('Slides: the Record dialog', async ({ page }) => {
  const frame = await artboard(page, 'deck')
  await frame.locator('[data-show-menu-button]').click()
  await frame.locator('[data-record-talk-open]').click()
  const dialog = frame.locator('[data-record-talk]')
  await expect(dialog).toBeVisible()
  expect.soft(await checkPart(page, 'record talk', '[data-record-talk]')).toEqual([])
  await closes(page, dialog)
})

test('Video: the Record the screen dialog', async ({ page }) => {
  test.skip(!featureVideo)
  const frame = await artboard(page, 'video')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-screen-recording]').click()
  const dialog = frame.locator('[data-record-screen]')
  await expect(dialog).toBeVisible()
  expect.soft(await checkPart(page, 'record screen', '[data-record-screen]')).toEqual([])
  await closes(page, dialog)
})

test('Slides: Check design and Check accessibility', async ({ page }) => {
  const frame = await artboard(page, 'deck')
  const check = frame.locator('[data-check-panel]')
  await chooseFileCommand(frame, 'file.checkDesign', check)
  await expect(check.locator('[data-check]').first()).toBeVisible()
  const found = await checkPart(page, 'check design', '[data-check-panel]')
  const access = frame.locator('[data-accessibility-panel]')
  await chooseFileCommand(frame, 'file.checkAccessibility', access)
  await expect(access.locator('section').first()).toBeVisible()
  found.push(...(await checkPart(page, 'deck accessibility', '[data-accessibility-panel]')))
  expect(found).toEqual([])
})

test('Design: the fold of Resize, and Living Photo', async ({ page }) => {
  const frame = await artboard(page, 'design')
  await pick(frame, 'picture')
  await frame.getByRole('button', { name: 'Living Photo', exact: true }).click()
  await expect(frame.locator('.living-panel, [data-living-panel]').first()).toBeVisible()
  const found = await checkPart(page, 'living photo', '[data-living-panel], .living-panel')
  await frame.getByRole('button', { name: 'Resize', exact: true }).click()
  await expect(frame.getByRole('dialog', { name: 'Resize design' })).toBeVisible()
  await frame.locator('[data-fold-row]').getByRole('combobox').click()
  await frame.getByRole('option', { name: 'Roll fold (trifold)' }).click()
  found.push(
    ...(await checkPart(page, 'resize, fold', ':is(dialog, [role="dialog"]):has([data-fold-row])')),
  )
  expect(found).toEqual([])
})

test('Slides: a diagram and its outline', async ({ page }) => {
  const frame = await artboard(page, 'deck')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-smartart="mind-map"]').click()
  await expect(frame.locator('[data-smartart-controls]')).toBeVisible()
  await frame.locator('[data-smartart-action="outline"]').click()
  const outline = frame.locator('[data-diagram-outline]')
  await expect(outline).toBeVisible()
  const found = await checkPart(page, 'diagram outline', '[data-diagram-outline]')
  await closes(page, outline)
  // last: Tab goes on from the controls to another element
  found.push(...(await checkPart(page, 'diagram controls', '[data-smartart-controls]')))
  expect(found).toEqual([])
})

test('Website: the Publish dialog', async ({ page }) => {
  const frame = await artboard(page, 'site')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  await frame.locator('[data-command="export.publish"]').click()
  const dialog = frame.locator('[data-publish-site]')
  await expect(dialog.locator('[data-publish-token]')).toBeVisible()
  await dialog.locator('[data-publish-options] summary').click()
  expect.soft(await checkPart(page, 'publish', '[data-publish-site]')).toEqual([])
  await closes(page, dialog)
})

test('Docs: Mail merge, Check Accessibility and Translate document', async ({ page }) => {
  await page.goto('./')
  const bodyXml =
    '<w:p><w:r><w:t>Dear {{Name}}</w:t></w:r></w:p><w:p><w:pPr><w:pStyle w:val="Heading3"/></w:pPr><w:r><w:t>Deep</w:t></w:r></w:p>'
  await dropFile(page, 'Letter.docx', await buildDocx({ bodyXml }), DOCX)
  const frame = await editor(page, 'docs')
  await expect(frame.locator('[data-ribbon-tab="review"]')).toBeVisible()
  await configureProvider(page)
  await openRibbonTab(frame, 'review')
  await frame.locator('[data-command="review.ribbonAccessibility"]').click()
  await expect(frame.locator('.accessibility-pane section').first()).toBeVisible()
  const found = await checkPart(page, 'docs accessibility', '.accessibility-pane')
  await frame.locator('[data-command="review.translate"]').click()
  await frame.locator('[data-command="review.translate-document"]').click()
  const translate = frame.locator('dialog.translate-document')
  await expect(translate).toBeVisible()
  found.push(...(await checkPart(page, 'docs translate', 'dialog.translate-document')))
  await closes(page, translate)
  await fileMenuItem(page, /^Mail merge…/)
  const merge = frame.locator('dialog.docs-mail-merge')
  await merge.locator('[data-mail-merge-table]').fill('Name\nAda\nBo')
  await expect(merge.getByRole('button', { name: 'Next record' })).toBeEnabled()
  found.push(...(await checkPart(page, 'mail merge', 'dialog.docs-mail-merge')))
  expect.soft(found).toEqual([])
  await closes(page, merge)
})

test('Sheets: Chart video and Check Accessibility', async ({ page }, info) => {
  await page.goto('./')
  const path = info.outputPath('stays.csv')
  await writeFile(path, 'City,2021,2022\nLisbon,4,2\nPorto,1,6\n')
  const frame = await openSheet(page, path)
  await expect.poll(() => cell(frame, 'C3')).toBe(6)
  await select(frame, 'A1:C3')
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Insert', exact: true }).click()
  await (await ribbonControl(frame, 'ribbon.insert-chart-video')).click()
  const dialog = frame.locator('.chart-video-dialog')
  await expect(dialog).toBeVisible()
  const found = await checkPart(page, 'chart video', '.chart-video-dialog')
  await closes(page, dialog)
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Review', exact: true }).click()
  await (await ribbonControl(frame, 'ribbon.check-accessibility')).click()
  const panel = frame.locator('.accessibility-window')
  await expect(panel).toBeVisible()
  found.push(...(await checkPart(page, 'sheets accessibility', '.accessibility-window')))
  expect.soft(found).toEqual([])
  await closes(page, panel)
})

test('Music: stems, the piano roll with its curve, and the tracks panel', async ({
  page,
}, info) => {
  await page.goto('./')
  const path = info.outputPath('roll.gladmusic')
  await writeFile(path, serializeText(newScore('Roll')))
  await openFile(page, path)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible()
  await fileMenuItem(page, /^Stems, one file per track/, /^Export$/)
  await expect(music.locator('.music-stems')).toBeVisible()
  const found = await checkPart(page, 'stems', '.music-stems')
  await closes(page, music.locator('.music-stems'))
  await music.locator('[data-command="music.drumGrid"]').click()
  await expect(music.locator('.music-drum-row').first()).toBeVisible()
  found.push(...(await checkPart(page, 'tracks panel', '.music-panel-body')))
  await music.locator('[data-command="music.pianoRoll"]').click()
  await music.locator('[data-command="music.curves"]').click()
  const lane = music.locator('.curve-lane svg')
  await lane.focus()
  await page.keyboard.press('Enter')
  await expect(lane.locator('circle')).toHaveCount(1)
  found.push(...(await checkPart(page, 'piano roll', '.music-roll')))
  expect(found).toEqual([])
})

test('Audio: a volume curve, and the layers of a made sound', async ({ page }, info) => {
  await page.goto('./')
  const tone = Float32Array.from({ length: 48000 }, (_, i) => 0.4 * Math.sin(i / 20))
  const wav = info.outputPath('tone.wav')
  await writeFile(wav, writeWav([tone], 48000))
  await openFile(page, wav)
  const audio = await editor(page, 'audio')
  await audio.locator('[data-command="track.curves"]').click()
  await audio.locator('.curve-lane svg').focus()
  await page.keyboard.press('Enter')
  await expect(audio.locator('.curve-lane circle')).toHaveCount(1)
  const found = await checkPart(page, 'audio curve', '.au-curve')
  const sound = info.outputPath('blip.gladsound')
  const layers = [{ recipe: 'tone', params: { freq: 700 } }, { recipe: 'tick' }]
  await writeFile(sound, JSON.stringify({ format: 'gladsound', schema: 1, layers }))
  await openFile(page, sound)
  const part = '.editor-panel:not([hidden]) .au-layers'
  await expect(page.locator(part)).toBeVisible()
  found.push(...(await checkPart(page, 'sound layers', part)))
  expect(found).toEqual([])
})

test('the sound effects library', async ({ page }) => {
  await page.goto('./')
  await page.locator('.create-slot:has(.create-card.audio) a.card-templates').click()
  const sounds = page.locator('#library-dialog')
  await expect(sounds.locator('[data-sound-library-status]')).toBeVisible()
  expect.soft(await checkPart(page, 'sound library', '#library-dialog')).toEqual([])
  await closes(page, sounds)
})

test('the Subtitle editor with its find bar and dialogs', async ({ page }) => {
  await page.goto('./')
  const srt = '1\n00:00:01,000 --> 00:00:02,000\nHello\n\n2\n00:00:01,500 --> 00:00:04,000\nthere\n'
  await dropFile(page, 'film.srt', Buffer.from(srt), 'application/x-subrip')
  const root = await editor(page, 'subtitles')
  await root.locator('[data-su-cue]').first().click()
  await page.keyboard.press('ControlOrMeta+f')
  await expect(root.locator('[data-su-find]')).toBeVisible()
  const found = await checkPart(page, 'subtitles', '.su-editor')
  await root.locator('[data-su-find] input').first().focus()
  await closes(page, root.locator('[data-su-find]'))
  for (const tool of ['shift', 'changeSpeed', 'sync']) {
    await root.locator('[data-command="menu.timing"]').click()
    await page.locator(`[data-command="toolbar.${tool}"][role="menuitem"]`).click()
    const dialog = root.locator('[data-su-dialog]')
    await expect(dialog).toBeVisible()
    found.push(...(await checkPart(page, `subtitles ${tool}`, '[data-su-dialog]')))
    await closes(page, dialog)
  }
  expect(found).toEqual([])
})

test("SVG Vector's curve editor and the area of an export", async ({ page }) => {
  test.skip(!featureSvg)
  await page.goto('./')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><circle id="ball" cx="60" cy="60" r="30" fill="#c00"/></svg>`
  await dropFile(page, 'drop.svg', Buffer.from(svg), 'image/svg+xml')
  const root = await editor(page, 'svg')
  await root.locator('.canvas-viewport [data-node-id="ball"]').first().click()
  await root.getByRole('radio', { name: 'Animate' }).click()
  await root.locator('[data-command="svg.timeline.curves"]').click()
  await expect(root.locator('.curve-editor')).toBeVisible()
  const found = await checkPart(page, 'svg timeline', '.timeline-dock')
  await fileMenuItem(page, /^Export/)
  await expect(page.locator('.export-dialog')).toBeVisible()
  found.push(...(await checkPart(page, 'svg export', '.export-dialog')))
  expect(found).toEqual([])
})

test('Code & Text: a project folder', async ({ page }, info) => {
  await page.addInitScript(() => {
    ;(window as Window & { showDirectoryPicker?: unknown }).showDirectoryPicker = async () => {
      const root = await navigator.storage.getDirectory()
      const project = await root.getDirectoryHandle('project', { create: true })
      const folder = await project.getDirectoryHandle('src', { create: true })
      for (const [dir, name] of [
        [project, 'README.md'],
        [folder, 'main.ts'],
      ] as const)
        await (await (await dir.getFileHandle(name, { create: true })).createWritable()).close()
      return project
    }
  })
  await page.goto('./')
  const path = info.outputPath('scratch.txt')
  await writeFile(path, 'scratch\n')
  await openFile(page, path)
  const code = await editor(page, 'code')
  await code.locator('[data-command="toolbar.project"]').click()
  const panel = code.locator('[data-code-project]')
  await panel.locator('.code-project-open').click()
  await panel.locator('[data-project-path="README.md"]').click()
  await expect(panel.locator('[data-project-text]')).toBeVisible()
  expect(await checkPart(page, 'project folder', '[data-code-project]')).toEqual([])
})

test('the image editor: Flare and My looks', async ({ page }) => {
  await page.goto('./')
  await openFile(page, `${samples}/viewers/photo.png`)
  const root = await editor(page, 'image')
  const found: string[] = []
  for (const filter of ['flare', 'looks']) {
    await root.locator('[data-pe-filter-menu]').click()
    await root.locator(`[data-pe-command-${filter}]`).click()
    const dialog = root.locator('[data-pe-dialog]')
    await expect(dialog.locator('button').nth(2)).toBeVisible()
    if (filter === 'looks') {
      await dialog.locator('[role="option"]').nth(1).click()
      await dialog.locator('[data-pe-look-save]').click()
    }
    found.push(...(await checkPart(page, `image ${filter}`, '[data-pe-dialog]')))
    await page.keyboard.press('Escape')
    if (await dialog.count()) await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  }
  expect(found).toEqual([])
})

test('PDF: the document properties', async ({ page }) => {
  await page.goto('./')
  await openFile(page, `${samples}/matrix.pdf`)
  const pdf = await editor(page, 'pdf')
  await fileMenuItem(page, /^(Document )?[Pp]roperties/)
  const properties = pdf.getByRole('dialog')
  await expect(pdf.getByTestId('prop-accessibility')).toBeVisible()
  const found = await checkPart(page, 'pdf properties', '[role="dialog"], dialog[open]')
  expect.soft(found).toEqual([])
  await closes(page, properties)
})

test('Batch convert: a recipe', async ({ page }) => {
  await page.goto('./#/convert')
  await page.locator('[data-convert-mode="recipe"]').check()
  for (const step of ['image-resize', 'image-watermark']) {
    await page.locator('[data-recipe-add]').click()
    await page.locator(`[role="option"][data-value="${step}"]`).click()
  }
  await expect(page.locator('[data-recipe-step]')).toHaveCount(2)
  expect(await checkPart(page, 'recipe', '[data-recipe]')).toEqual([])
})

test('the content manager', async ({ page }) => {
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'Authorization, Content-Type, X-GitHub-Api-Version',
    'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE',
  }
  const github = fakeContent({
    '.pages.yml': `media: { input: public/assets, output: /assets }
content:
  - name: posts
    label: Posts
    type: collection
    path: posts
    fields:
      - { name: title, label: Title, type: string, required: true }
      - { name: date, label: Date, type: date }
      - { name: image, label: Picture, type: image }
      - { name: tags, label: Tags, type: string, list: true }
      - { name: steps, label: Steps, type: text, list: true }
      - { name: body, label: Text, type: rich-text }
`,
    'posts/one.md':
      '---\ntitle: One\ndate: 2026-01-01\ntags: [a, b]\nsteps: [Mix, Bake]\n---\nFirst text.\n',
    'public/assets/loaf.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>',
  })
  await page.route('https://api.github.com/**', async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const { authorization } = await request.allHeaders()
    const answer = await github.fetch(request.url(), {
      method: request.method(),
      headers: { authorization: authorization! },
      body: request.postData(),
    })
    return route.fulfill({
      status: answer.status,
      headers: { ...cors, 'content-type': 'application/json' },
      body: Buffer.from(await answer.arrayBuffer()),
    })
  })
  await page.goto('./#/content?repository=ada/bakery')
  await expect(page.locator('[data-publish-token]')).toBeVisible()
  const found = await checkPart(page, 'content: start', '[data-content]')
  await page.locator('[data-publish-token]').fill(GITHUB_TOKEN)
  await page.locator('[data-content-connect]').click()
  await expect(page.locator('[data-content-row]')).toBeVisible()
  found.push(...(await checkPart(page, 'content: list', '[data-content]')))
  await page.locator('[data-content-as-table]').click()
  found.push(...(await checkPart(page, 'content: table', '[data-content]')))
  await page.locator('[data-content-row]').click()
  await expect(page.locator('[data-at="body"] .ProseMirror')).toBeVisible()
  const folded = page.locator('[data-content] details:not([open]) > summary')
  while (await folded.count()) await folded.first().click()
  found.push(...(await checkPart(page, 'content: article', '[data-content]')))
  await page.locator('[data-content-cover]').click()
  const pictures = page.locator('[data-content] dialog')
  await expect(pictures.locator('[data-content-media] button')).toBeVisible()
  found.push(...(await checkPart(page, 'content: choose a picture', '[data-content] dialog')))
  await closes(page, pictures)
  await page.goto('./#/content?repository=ada/bakery&at=media:0')
  await page.locator('[data-content-media] button').click()
  await expect(page.locator('[data-content-chosen]')).toBeVisible()
  found.push(...(await checkPart(page, 'content: pictures', '[data-content]')))
  expect(found).toEqual([])
})
