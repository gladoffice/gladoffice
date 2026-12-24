// SPDX-License-Identifier: Apache-2.0
// Bad networks (docs/spec/quality.md, Bad networks): a download cut half-way, a
// connection of a few KB/s, and one that keeps dropping. The test plays the host
// (net-host.ts): it serves the production build, and the template, picture and font
// sites when the build has them, on the origins the build was made for, and can slow,
// cut and refuse their responses, the service worker's included.
//
// Needs a production build (`bun run build:web`; with the converter for the converter
// test). Serves the main site on GLADOFFICE_TEST_NET_PORT (default: the lane's preview port
// + 40, docs/testing/e2e.md, Ports); run with GLADOFFICE_TEST_URL set so Playwright starts
// no preview of its own, and with
// GLADOFFICE_TEST_TEMPLATES_URL, GLADOFFICE_TEST_IMAGES_URL and GLADOFFICE_TEST_FONTS_URL
// when the build has those sites (the test then serves them on those origins).
// The slow and flapping tests use Chromium's DevTools protocol; the rest run anywhere the
// host can be reached.
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  expect,
  test,
  type BrowserContext,
  type Download,
  type FrameLocator,
  type Page,
} from '@playwright/test'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import { readAnnotations } from '../../apps/pdf/src/engine/pdfium/annots'
import { writeWav } from '../../packages/audio-core/src/wav'
import { withWavLabels } from '../../packages/audio-core/src/wav-labels'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { TEMPLATE_FOLDER, templateShardFile } from '@gladoffice/templates/shards'
import {
  closeActive,
  converterManifest,
  dropFile,
  editableKinds,
  editor,
  emulateConnection,
  fallbackFileApis,
  lanePort,
  measure,
  openFile,
  recoveryBytes,
  repoRoot,
  saveDownload,
  savedSession,
  sparseBuild,
  sparseNoPictures,
  testDist as dist,
  useTemplate,
  type EditorRoot,
  type Kind,
} from './helpers'
import { TestNetwork, type SiteRoot } from './net-host'
import { GLAD_MIME, gladBytes, gladText } from './glad-file'
import { inspectPdf, samplePdf } from './pdf-helpers'
import { cell, openSheet } from './sheets-helpers'

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

const port = Number(process.env.GLADOFFICE_TEST_NET_PORT ?? lanePort(40))
const main = `http://127.0.0.1:${port}`
const templateSite = process.env.GLADOFFICE_TEST_TEMPLATES_URL
const pictureSites = process.env.GLADOFFICE_TEST_IMAGES_URL?.split(',').map((url) => url.trim())
const fontSite = process.env.GLADOFFICE_TEST_FONTS_URL

const sites: SiteRoot[] = [{ root: dist, origin: main, main: true }]
if (templateSite) sites.push({ root: join(repoRoot, 'dist-tmpl'), origin: templateSite })
pictureSites?.forEach((origin, n) =>
  sites.push({ root: join(repoRoot, n ? `dist-img${n}` : 'dist-img'), origin }),
)
if (fontSite) sites.push({ root: join(repoRoot, 'dist-font'), origin: fontSite })
const net = new TestNetwork(sites)

/** where the build reads templates, pictures and fonts */
const templateBase = templateSite ?? `${main}/templates/`
const pictureBase = pictureSites?.[0] ?? `${templateBase}img/`
const fontBase = fontSite ?? `${main}/fonts/`

let built = false
try {
  built = !!readFileSync(join(dist, 'editor-preload.json'))
} catch {
  /* no build */
}
test.skip(!built, 'needs a production build')
test.use({ baseURL: main, viewport: { width: 1440, height: 900 } })
test.setTimeout(240_000)

test.beforeAll(async () => net.start())
test.afterAll(async () => net.stop())

test.beforeEach(async ({ page }) => {
  net.up()
  net.sent.clear()
  await fallbackFileApis(page)
})

async function controlledShell(page: Page) {
  await page.goto('/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((done) =>
        navigator.serviceWorker.addEventListener('controllerchange', () => done(), {
          once: true,
        }),
      )
  })
}

const failurePanel = (page: Page) => page.locator('.editor-panel:not([hidden]) .editor-error')
/** the shell's warning that the offline cache is full or unavailable */
const cacheWarning = (page: Page) => page.locator('#notices').getByText(/Offline caching/)
const releaseNotice = (page: Page) =>
  page
    .locator('#notices')
    .getByText('A new version of GladOffice is available. Reload to continue.')

/**
 * Every response the service worker keeps is whole: its body is as long as the file the
 * host serves. Returns the URLs it holds that match `test`.
 */
async function cachedWhole(page: Page, test: (url: string) => boolean): Promise<string[]> {
  const kept = await page.evaluate(async () => {
    const all: { url: string; size: number }[] = []
    for (const name of await caches.keys()) {
      const cache = await caches.open(name)
      for (const request of await cache.keys()) {
        const response = await cache.match(request)
        all.push({ url: request.url, size: (await response!.arrayBuffer()).byteLength })
      }
    }
    return all
  })
  const matching = kept.filter(({ url }) => test(url))
  for (const { url, size } of matching) expect(size, url).toBe(net.size(url))
  return matching.map(({ url }) => url)
}

/** the path of `url` under `base`, or undefined when it is not there */
function below(base: string, url: URL): string | undefined {
  return url.href.startsWith(base) ? url.href.slice(base.length) : undefined
}
// the template shards (architecture.md, Templates, Template shards)
const templateFile = (url: URL) =>
  (below(templateBase, url) ?? '').startsWith(TEMPLATE_FOLDER) && url.pathname.endsWith('.json')
const pictureFile = (url: URL) =>
  [pictureBase, ...(pictureSites?.slice(1) ?? [])].some((base) => below(base, url) !== undefined)
const fontFile = (url: URL) => (below(fontBase, url) ?? '').endsWith('.woff2')
const loraFile = (url: URL) => fontFile(url) && url.pathname.includes('/lora/')
const convertPiece = (url: URL) => /^convert\/.+\.gz$/.test(below(`${main}/`, url) ?? '')
const assetFile = (url: URL) => below(`${main}/`, url)?.startsWith('assets/') === true

async function designReady(page: Page) {
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 60_000,
  })
  return page.frameLocator('iframe[data-editor-kind="design"]').last()
}

async function openWebsiteTemplate(page: Page) {
  await page
    .locator('.templates-section')
    .getByRole('link', { name: 'Website', exact: true })
    .click()
  await useTemplate(
    page.getByRole('dialog', { name: 'Template library' }).getByTestId('template-card').first(),
  )
}

/** A design whose text uses Lora, opened from a dropped file. */
async function loraDesign(page: Page, name: string) {
  const doc = createDocument({ width: 1080, height: 1080 })
  doc.pages[0]!.elements = [
    createText({ text: 'Quarterly results', fontFamily: 'Lora', fontSize: 64, x: 80, y: 120 }),
  ]
  await dropFile(page, name, gladBytes(doc), GLAD_MIME)
  const frame = await designReady(page)
  await expect(frame.getByText('Quarterly results').first()).toBeVisible()
  return frame
}

/** whether the frame drew Lora in a loaded face */
const loraLoaded = (frame: Awaited<ReturnType<typeof designReady>>) =>
  frame.locator('body').evaluate(async () => {
    await document.fonts.ready
    return [...document.fonts].some(
      (face) => face.family.replace(/["']/g, '') === 'Lora' && face.status === 'loaded',
    )
  })

/** Use the editor's actual export dialog and shell download path. */
async function exportDialog(frame: Awaited<ReturnType<typeof designReady>>, format: 'PNG' | 'PDF') {
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle(`Export as ${format}`).click()
  await dialog.getByRole('button', { name: '1x', exact: true }).click()
  return dialog
}

async function cutLora(page: Page) {
  await controlledShell(page)
  net.slow = [{ test: loraFile, rate: 2_000 }]
  const frame = await loraDesign(page, 'Retry.glad')
  await expect.poll(() => net.sendingNow(loraFile, 1_000), { timeout: 60_000 }).toBe(true)
  // only the fonts fail, as when the font site is unreachable: the editor's own code (the
  // Export dialog loads when first shown) stays available, also when a local build serves
  // the fonts from the main origin
  net.goDownFiles(fontFile)
  await expect
    .poll(() =>
      frame.locator('body').evaluate(async () => {
        await document.fonts.ready
        return [...document.fonts].some(
          (face) => face.family.replace(/["']/g, '') === 'Lora' && face.status === 'error',
        )
      }),
    )
    .toBe(true)
  return frame
}

/** what an opened editor of `kind` fetches while idle, its save's code first */
const listed = (list: 'editors' | 'likely' | 'save', kind: string): string[] =>
  built
    ? (JSON.parse(readFileSync(join(dist, 'editor-preload.json'), 'utf8'))[list][kind] ?? [])
    : []
const likelyFiles = (kind: string) => listed('likely', kind)

const activeTab = (page: Page) => page.locator('.tab[aria-selected="true"]')

async function save(page: Page) {
  const next = page.waitForEvent('download', { timeout: 120_000 })
  await page.keyboard.press('ControlOrMeta+s')
  return next
}

// docs/spec/shell.md, No editor before the first open: a save's code is there before it is needed
test.describe('the connection lost after a document has opened', () => {
  const workbook = resolve(repoRoot, 'apps/sheets/fixtures/generated/compatibility-basic.xlsx')

  async function editA1(page: Page, frame: FrameLocator, value: string) {
    await frame.locator('#univer-container [contenteditable="true"]').first().focus()
    await page.keyboard.type(value)
    await page.keyboard.press('Enter')
    await expect.poll(() => cell(frame, 'A1')).toBe(value)
  }
  /** the text of every XML part of an Office file */
  async function textOf(bytes: Uint8Array): Promise<string> {
    const { strFromU8, unzipSync } = await import('fflate')
    const parts = Object.entries(unzipSync(bytes)).filter(([name]) => name.endsWith('.xml'))
    return parts.map(([, part]) => strFromU8(part)).join()
  }
  /** The line drops once the browser has what a save of `kind` runs, or the `list` asked for. */
  async function lostOnceFetched(page: Page, kind: string, list: 'likely' | 'save' = 'save') {
    const files = listed(list, kind)
    // Code & Text loads nothing after its opening
    if (kind !== 'code') expect(files.length).toBeGreaterThan(0)
    const missing = () =>
      page.evaluate(async (files) => {
        const kept = await Promise.all(
          files.map((file) => caches.match(new URL(file, document.baseURI))),
        )
        return files.filter((_, at) => !kept[at])
      }, files)
    await expect.poll(missing, { timeout: 120_000 }).toEqual([])
    net.goDown()
  }
  /** The edit `text` gets a recovery copy and is saved, with the connection still gone. */
  async function keptAndSaved(page: Page, name: string, text: string) {
    const copy = async () => {
      const bytes = await recoveryBytes(page, name)
      return bytes ? textOf(bytes) : ''
    }
    await expect.poll(copy, { timeout: 60_000 }).toContain(text)
    const file = await (await save(page)).path()
    expect(await textOf(new Uint8Array(readFileSync(file)))).toContain(text)
    await expect(page.locator('#notices [role="alert"]')).toHaveCount(0)
  }

  test('an .xlsx edited for the first time offline has a recovery copy and saves', async ({
    page,
  }) => {
    await controlledShell(page)
    const frame = await openSheet(page, workbook)
    await lostOnceFetched(page, 'sheets')
    await editA1(page, frame, 'Typed offline')
    await keptAndSaved(page, 'compatibility-basic.xlsx', 'Typed offline')
  })

  test('a .docx edited on a metered line has a recovery copy and saves once the line is gone', async ({
    page,
  }) => {
    await emulateConnection(page, { saveData: true })
    await controlledShell(page)
    const bytes = await buildDocx({ bodyXml: '<w:p><w:r><w:t>Dear Ann</w:t></w:r></w:p>' })
    await dropFile(page, 'letter.docx', bytes, DOCX_MIME)
    const text = (await editor(page, 'docs')).locator('.editor-scroll .tiptap').first()
    await expect(text).toHaveText('Dear Ann')
    await text.click()
    await page.keyboard.type('Typed online ')
    await expect(text).toContainText('Typed online')
    await lostOnceFetched(page, 'docs')
    await page.keyboard.type('Typed offline ')
    await expect(text).toContainText('Typed offline')
    await keptAndSaved(page, 'letter.docx', 'Typed offline')
  })

  const words = 'Typed offline'
  const hasWords = (bytes: Uint8Array) => Buffer.from(bytes).includes(words)
  const drawing = '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160"></svg>\n'
  const design = (kind: 'slides' | 'design') => {
    const doc = createDocument({ width: 1280, height: 720 })
    return {
      name: `${kind}.glad`,
      type: GLAD_MIME,
      bytes: () => gladBytes(kind === 'slides' ? { ...doc, kind: 'deck' } : doc),
      async edit(page: Page, root: EditorRoot) {
        await root.locator('.artboard-viewport').click({ position: { x: 10, y: 10 } })
        await page.keyboard.press('t')
        const text = root.locator('.artboard-page-shell [data-artboard-page] .text-editing')
        await expect(text).toBeFocused()
        await page.keyboard.type(words)
        await expect(text).toHaveText(words)
        await page.keyboard.press('Escape')
      },
      holds: (bytes: Uint8Array) => gladText(bytes).includes(words),
    }
  }
  interface OfflineEdit {
    name: string
    type: string
    bytes: () => Uint8Array | Promise<Uint8Array>
    edit: (page: Page, root: EditorRoot) => Promise<void>
    /** whether a recovery copy has the edit, and a saved file where `saved` does not say */
    holds: (bytes: Uint8Array) => boolean | Promise<boolean>
    saved?: (bytes: Uint8Array) => boolean
  }
  /** one first edit of each kind; a workbook's is the .xlsx test above */
  const offlineEdits: Partial<Record<Kind, OfflineEdit>> = {
    docs: {
      name: 'letter.docx',
      type: DOCX_MIME,
      bytes: () => buildDocx({ bodyXml: '<w:p><w:r><w:t>Dear Ann</w:t></w:r></w:p>' }),
      async edit(page, root) {
        await root.locator('.editor-scroll .tiptap').first().click()
        await page.keyboard.type(words)
      },
      holds: async (bytes) => (await textOf(bytes)).includes(words),
    },
    slides: design('slides'),
    design: design('design'),
    pdf: {
      name: 'sample.pdf',
      type: 'application/pdf',
      bytes: () => readFileSync(samplePdf),
      // a note: text on the page may need a font, which comes from the network
      async edit(_page, root) {
        await root.getByTestId('tab-review').click()
        await root.getByTestId('tool-note').click()
        await root.getByTestId('page-0').click({ position: { x: 120, y: 120 } })
        await root.getByTestId('prop-contents').fill(words)
        await root.getByTestId('prop-contents').blur()
      },
      holds: (bytes) =>
        inspectPdf(bytes, (doc) => readAnnotations(doc, 0).some((note) => note.contents === words)),
    },
    image: {
      name: 'icon.png',
      type: 'image/png',
      bytes: () => readFileSync(resolve(repoRoot, 'apps/web/public/icon-192.png')),
      async edit(_page, root) {
        await root.locator('[data-pe-new-layer]').click()
        await expect(root.locator('[data-pe-layer]')).toHaveCount(2)
      },
      // the copy keeps the layers, as a PSD; the file is a PNG again
      holds: (bytes) => Buffer.from(bytes).subarray(0, 4).toString('latin1') === '8BPS',
      saved: (bytes) => Buffer.from(bytes).subarray(1, 4).toString('latin1') === 'PNG',
    },
    svg: {
      name: 'drawing.svg',
      type: 'image/svg+xml',
      bytes: () => Buffer.from(drawing),
      async edit(page, root) {
        await root.getByRole('button', { name: 'Rectangle', exact: true }).click()
        const artboard = await measure(root.getByRole('img', { name: /artboard/ }))
        const at = (x: number, y: number) =>
          [artboard.x + artboard.width * x, artboard.y + artboard.height * y] as const
        await page.mouse.move(...at(0.3, 0.3))
        await page.mouse.down()
        await page.mouse.move(...at(0.7, 0.7), { steps: 8 })
        await page.mouse.up()
      },
      holds: (bytes) => Buffer.from(bytes).includes('<rect'),
    },
    code: {
      name: 'notes.txt',
      type: 'text/plain',
      bytes: () => Buffer.from('First line\n'),
      async edit(page, root) {
        await root.locator('.cm-content').click()
        await page.keyboard.type(words)
      },
      holds: hasWords,
    },
    music: {
      name: 'morning-light.gladmusic',
      type: 'application/json',
      bytes: () => readFileSync(resolve(repoRoot, 'fixtures/music/morning-light.gladmusic')),
      async edit(_page, root) {
        const melody = root.locator('.music-track[data-track="melody"]')
        await melody.locator('.music-track-name').dblclick()
        await melody.locator('.music-track-name-input').fill(words)
        await melody.locator('.music-track-name-input').press('Enter')
      },
      holds: hasWords,
    },
    audio: {
      name: 'talk.wav',
      type: 'audio/wav',
      // its label brings the label strip with the opening
      bytes: () =>
        withWavLabels(writeWav([new Float32Array(44_100).fill(0.1)], 44_100), [
          { id: 'l1', at: 11_025, end: 11_025, text: 'Verse' },
        ]),
      async edit(_page, root) {
        await expect(root.locator('.au-labels')).toContainText('Verse')
        await root.locator('[data-command="menu.edit"]').click()
        await root.locator('[data-command="toolbar.addLabel"]').click()
        await expect(root.locator('.au-label-field')).toBeFocused()
        await root.locator('.au-label-field').fill(words)
        await root.locator('.au-label-field').press('Enter')
      },
      holds: hasWords,
    },
  }

  for (const { kind } of editableKinds.filter(({ kind }) => kind !== 'sheets'))
    test(`${kind}: the first edit after the line is gone has a recovery copy and saves`, async ({
      page,
    }, testInfo) => {
      test.skip(!listed('editors', kind).length, `${kind} is not in this build`)
      const { name, type, bytes, edit, holds, saved = holds } = offlineEdits[kind]!
      await controlledShell(page)
      await dropFile(page, name, await bytes(), type)
      const root = await editor(page, kind)
      // the edit's own code with the save's
      await lostOnceFetched(page, kind, 'likely')
      await edit(page, root)
      const kept = async () => {
        const copy = await recoveryBytes(page, name)
        return !!copy && holds(copy)
      }
      await expect.poll(kept, { timeout: 60_000 }).toBe(true)
      expect(await saved((await saveDownload(page, testInfo, name)).bytes)).toBe(true)
      await expect(page.locator('#notices [role="alert"]')).toHaveCount(0)
    })

  for (const { kind, type } of editableKinds)
    test(`a new ${kind} document whose recovery copy lost the connection saves once it is back`, async ({
      page,
    }, testInfo) => {
      test.skip(!listed('editors', kind).length, `${kind} is not in this build`)
      // metered: nothing but the recovery copy, soon after the opening, asks for its code
      await emulateConnection(page, { saveData: true })
      await controlledShell(page)
      const files = listed('save', kind)
      const code = (url: URL) => files.includes(below(`${main}/`, url) ?? '')
      await page.goto(`/#/new/${type}`)
      // some of these files an opening runs too, as a workbook's CSV reader: held before it, a
      // new document never opened
      await editor(page, kind)
      net.hold = [code]
      const kept = async () => (await savedSession(page)).tabs.map((tab) => tab.kind)
      // a new document whose copy needs none of these files has it at once
      const askedOrKept = async () => net.sendingNow(code, 0) || (await kept()).includes(kind)
      await expect.poll(askedOrKept, { timeout: 60_000 }).toBe(true)
      net.goDown()
      const answer = () =>
        page.evaluate(
          (file) =>
            fetch(file).then(
              () => 'here',
              () => 'lost',
            ),
          `${main}/nothing.json`,
        )
      await expect.poll(answer).toBe('lost')
      net.up()
      const { bytes } = await saveDownload(page, testInfo, 'kept')
      // a new text file is empty
      if (kind !== 'code') expect(bytes.length).toBeGreaterThan(0)
      await expect.poll(kept, { timeout: 60_000 }).toEqual([kind])
    })

  test('a workbook whose save lost the connection before its code came saves once it is back', async ({
    page,
  }) => {
    await controlledShell(page)
    net.hold = [(url) => assetFile(url) && url.pathname.includes('/save-plan-')]
    const frame = await openSheet(page, workbook)
    await editA1(page, frame, 'Typed offline')
    net.goDown()
    await page.keyboard.press('ControlOrMeta+s')
    await expect(
      page.locator('#notices').getByText(/^Could not save “compatibility-basic/),
    ).toBeVisible({ timeout: 60_000 })
    await expect(activeTab(page)).toHaveClass(/is-dirty/)
    net.up()
    const file = await (await save(page)).path()
    expect(await textOf(new Uint8Array(readFileSync(file)))).toContain('Typed offline')
    // the workbook stays open in its engine
    await expect.poll(() => cell(frame, 'A1')).toBe('Typed offline')
  })
})

// Slides' opening leaves out the page's own PowerPoint code (`artboardLikely`,
// apps/web/src/kind-build-rules.ts) and the workers (`artboardWorkers`)
test.describe('a .pptx before the code after the opening is there', () => {
  const deck = resolve(repoRoot, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx')
  const importWorker = (url: URL) => assetFile(url) && url.pathname.includes('/pptxImport.worker-')
  const saveWorker = (url: URL) =>
    assetFile(url) && url.pathname.includes('/pptxSave.worker-modules-')
  const pagePptx = new Set(
    likelyFiles('slides').filter(
      (file) =>
        file.endsWith('.js') &&
        !file.includes('/pptxSave.worker') &&
        readFileSync(join(dist, file), 'utf8').includes('ppt/presentation.xml'),
    ),
  )
  const pageCode = (url: URL) => pagePptx.has(below(`${main}/`, url) ?? '')

  async function partsOf(download: Download): Promise<string[]> {
    const { unzipSync } = await import('fflate')
    return Object.keys(unzipSync(new Uint8Array(readFileSync(await download.path()))))
  }
  const mediaOf = (parts: string[]) => parts.filter((name) => /^ppt\/media\/./.test(name))

  async function insertPicture(frame: Awaited<ReturnType<typeof designReady>>) {
    const pictures = frame.locator(
      '[data-artboard-page]:not([data-page-thumb] *) [data-el-type="image"]',
    )
    const before = await pictures.count()
    await frame.getByRole('button', { name: 'Uploads', exact: true }).first().click()
    const uploads = frame.locator('[aria-label="Uploads"]')
    await uploads
      .locator('input[type="file"]')
      .setInputFiles(resolve(repoRoot, 'apps/web/public/icon-192.png'))
    await uploads.locator('[role="button"][draggable="true"]').first().click()
    await expect(pictures).toHaveCount(before + 1)
    return pictures
  }

  test('it opens, presents and saves with a new picture on a slow line, each waiting for what it needs', async ({
    page,
  }) => {
    expect(pagePptx.size).toBeGreaterThan(0)
    await controlledShell(page)
    net.hold = [importWorker, saveWorker, pageCode]
    await openFile(page, deck)
    await expect.poll(() => net.sendingNow(importWorker, 0), { timeout: 60_000 }).toBe(true)
    await expect(activeTab(page)).toHaveAttribute('aria-busy', 'true')
    await expect(failurePanel(page)).toHaveCount(0)
    net.release(importWorker)
    const frame = await editor(page, 'slides')
    await expect(frame.getByText('Q3 Business Review').first()).toBeVisible()

    await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
    const show = frame.locator('[data-show-ink]')
    await expect(show).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(show).toHaveCount(0)

    await frame.locator('body').click({ position: { x: 5, y: 5 } })
    const first = save(page)
    await expect(activeTab(page).locator('.tab-saving')).toBeVisible({ timeout: 30_000 })
    await expect.poll(() => net.sendingNow(saveWorker, 0), { timeout: 60_000 }).toBe(true)
    net.release(saveWorker)
    const original = mediaOf(await partsOf(await first))
    await expect(activeTab(page)).toHaveAttribute('aria-busy', 'false')

    // the save worker asks the page for a new picture; the opening's code reads it, while the
    // page's own PowerPoint code stays on its way
    await insertPicture(frame)
    expect(mediaOf(await partsOf(await save(page)))).toHaveLength(original.length + 1)
    await expect(frame.getByText(/could not be exported to PowerPoint/)).toHaveCount(0)
  })

  test('a save that lost the connection before its code came says so, keeps the work, and saves it once back', async ({
    page,
  }) => {
    await controlledShell(page)
    net.hold = [saveWorker, pageCode]
    await openFile(page, deck)
    const frame = await editor(page, 'slides')
    await expect(frame.getByText('Q3 Business Review').first()).toBeVisible()
    const pictures = await insertPicture(frame)
    const shown = await pictures.count()
    net.goDown()
    await page.keyboard.press('ControlOrMeta+s')
    await expect(
      page.locator('#notices').getByText(/^Could not save “01_standard_business/),
    ).toBeVisible({ timeout: 60_000 })
    await expect(activeTab(page)).toHaveClass(/is-dirty/)
    await expect(pictures).toHaveCount(shown)
    await expect(releaseNotice(page)).toHaveCount(0)
    net.up()
    const original = mediaOf(
      Object.keys((await import('fflate')).unzipSync(new Uint8Array(readFileSync(deck)))),
    )
    const parts = await partsOf(await save(page))
    expect(mediaOf(parts)).toHaveLength(original.length + 1)
  })
})

test.describe('a silent template stall', () => {
  // Test the active request without the worker serving an earlier complete preview.
  test.use({ serviceWorkers: 'block' })
  test('a stalled template ends in Try again and opens when the connection recovers', async ({
    page,
  }) => {
    const id = 'website-a-map-before-a-viewing-g30960'
    net.stall = [(url) => url.href === `${templateBase}${templateShardFile(id)}`]
    await page.goto(`/#/templates/${id}`)
    // The preview also has the quiet limit; its failed preview can still be opened.
    await page
      .locator('.template-preview')
      .getByRole('button', { name: 'Use this template' })
      .click({ timeout: 60_000 })
    const failure = failurePanel(page)
    await expect(failure).toBeVisible({ timeout: 45_000 })
    await expect(failure).toContainText('Check your connection')
    await expect(cacheWarning(page)).toHaveCount(0)
    net.up()
    net.cut()
    await failure.getByRole('button', { name: 'Try again' }).click()
    await designReady(page)
    await expect(failurePanel(page)).toHaveCount(0)
  })
})

test('export retries a failed font in the same document', async ({ page }) => {
  const frame = await cutLora(page)
  net.up()
  const dialog = await exportDialog(frame, 'PNG')
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  expect(download.suggestedFilename()).toMatch(/\.png$/)
  expect(await download.failure()).toBeNull()
  await expect.poll(() => loraLoaded(frame)).toBe(true)
  await expect(frame.getByRole('alertdialog')).toHaveCount(0)
})

test('an export warns about fonts that still fail and Cancel keeps the document open', async ({
  page,
}) => {
  const frame = await cutLora(page)
  const dialog = await exportDialog(frame, 'PDF')
  const downloads: string[] = []
  page.on('download', (download) => downloads.push(download.suggestedFilename()))
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const warning = frame.getByRole('alertdialog', { name: 'Export' })
  await expect(warning).toContainText('Some fonts could not be downloaded: Lora.')
  await expect(warning).toContainText('Check your connection')
  await warning.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toBeVisible()
  await expect(frame.getByText('Quarterly results').first()).toBeVisible()
  expect(downloads).toEqual([])
  net.up()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  expect(download.suggestedFilename()).toMatch(/\.pdf$/)
  expect(await download.failure()).toBeNull()
  await expect.poll(() => loraLoaded(frame)).toBe(true)
})

test.describe('a download cut half-way', () => {
  test('an editor download cut mid-way keeps no partial file, says it could not open, and Try again opens it', async ({
    page,
  }) => {
    await controlledShell(page)
    net.slow = [{ test: assetFile, rate: 400_000 }]
    await page.locator('.create-card.sheets').click()
    await expect.poll(() => net.sendingNow(assetFile, 200_000), { timeout: 60_000 }).toBe(true)
    net.goDown()
    const failure = failurePanel(page)
    await expect(failure).toBeVisible({ timeout: 60_000 })
    await expect(failure).toContainText('Check your connection')
    // not taken for a new release: the page stays, with its tab
    await page.waitForTimeout(3000)
    await expect(failure).toBeVisible()
    await expect(releaseNotice(page)).toHaveCount(0)
    await expect(cacheWarning(page)).toHaveCount(0)
    await cachedWhole(page, (url) => url.startsWith(`${main}/assets/`))
    net.up()
    await failure.getByRole('button', { name: 'Try again' }).click()
    await editor(page, 'sheets')
    await expect(failurePanel(page)).toHaveCount(0)
  })

  test('an editor download cut by going offline says to check the connection, and Try again opens it online', async ({
    page,
    context,
    browserName,
  }) => {
    // The browser goes offline, then the host drops the connection: Firefox's offline
    // emulation does not cut a download already under way. Playwright's WebKit cannot load
    // anything after setOffline (offline.spec.ts), so there the page itself reports offline.
    const setOnline = async (online: boolean) => {
      if (browserName !== 'webkit') return context.setOffline(!online)
      await page.evaluate((online) => {
        Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online })
        window.dispatchEvent(new Event(online ? 'online' : 'offline'))
      }, online)
    }
    await controlledShell(page)
    net.slow = [{ test: assetFile, rate: 400_000 }]
    await page.locator('.create-card.sheets').click()
    await expect.poll(() => net.sendingNow(assetFile, 200_000), { timeout: 60_000 }).toBe(true)
    await setOnline(false)
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false)
    net.goDown()
    const failure = failurePanel(page)
    await expect(failure).toBeVisible({ timeout: 60_000 })
    await expect(failure).toContainText('Check your connection')
    await expect(cacheWarning(page)).toHaveCount(0)
    await cachedWhole(page, (url) => url.startsWith(`${main}/assets/`))
    net.up()
    await setOnline(true)
    await failure.getByRole('button', { name: 'Try again' }).click()
    await editor(page, 'sheets')
  })

  test('a template download cut mid-way says it could not open, and Try again opens it', async ({
    page,
  }) => {
    await controlledShell(page)
    // The preview (and the gallery's cards) load the template at full speed; Use then
    // downloads it again for the editor, slowly, with no copy left in the caches.
    await page
      .locator('.templates-section')
      .getByRole('link', { name: 'Website', exact: true })
      .click()
    await page
      .getByRole('dialog', { name: 'Template library' })
      .getByTestId('template-card')
      .first()
      .click()
    const use = page.locator('.template-preview').getByRole('button', { name: 'Use this template' })
    await expect(use).toBeEnabled({ timeout: 60_000 })
    // the template shards sit in template/ of the template site, or of the main site's templates/
    await page.evaluate(async (base) => {
      for (const name of await caches.keys()) {
        const cache = await caches.open(name)
        for (const request of await cache.keys())
          if (request.url.startsWith(base) && request.url.endsWith('.json'))
            await cache.delete(request)
      }
    }, templateBase + TEMPLATE_FOLDER)
    net.slow = [{ test: templateFile, rate: 2_000 }]
    await use.click()
    await expect.poll(() => net.sendingNow(templateFile, 1_000), { timeout: 60_000 }).toBe(true)
    net.goDown()
    const failure = failurePanel(page)
    await expect(failure).toBeVisible({ timeout: 60_000 })
    await expect(cacheWarning(page)).toHaveCount(0)
    await cachedWhole(page, (url) => templateFile(new URL(url)))
    net.up()
    await failure.getByRole('button', { name: 'Try again' }).click()
    await designReady(page)
    await expect(failurePanel(page)).toHaveCount(0)
  })

  test('a font cut mid-download draws in a fallback, keeps no partial file, and loads once the network is back', async ({
    page,
  }) => {
    await controlledShell(page)
    net.slow = [{ test: loraFile, rate: 2_000 }]
    const frame = await loraDesign(page, 'First.glad')
    await expect.poll(() => net.sendingNow(loraFile, 1_000), { timeout: 60_000 }).toBe(true)
    net.goDown()
    // the text stays on the page, in a fallback face, and nothing is left loading
    await expect.poll(() => loraLoaded(frame)).toBe(false)
    await expect(frame.getByText('Quarterly results').first()).toBeVisible()
    await expect(cacheWarning(page)).toHaveCount(0)
    await cachedWhole(page, (url) => fontFile(new URL(url)))
    net.up()
    await closeActive(page)
    const second = await loraDesign(page, 'Second.glad')
    await expect.poll(() => loraLoaded(second)).toBe(true)
  })

  test('the converter cut mid-download says the file could not open, keeps no partial piece, and Try again converts it', async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName === 'webkit',
      "Linux WebKit never reports the cut connection to the converter frame's worker: the download stalls until the converter's own 180 s quiet limit",
    )
    await controlledShell(page)
    test.skip(!(await converterManifest(page)), 'built without GLADOFFICE_CONVERT_DIR')
    net.slow = [{ test: convertPiece, rate: 2_000_000 }]
    const doc = readFileSync(
      resolve(repoRoot, 'packages/file-parse/tests/fixtures/legacy-sample.doc'),
    )
    await dropFile(page, 'Legacy.doc', doc, 'application/msword')
    await expect.poll(() => net.sendingNow(convertPiece, 3_000_000), { timeout: 60_000 }).toBe(true)
    net.goDown()
    const failure = failurePanel(page)
    await expect(failure).toBeVisible({ timeout: 90_000 })
    await expect(cacheWarning(page)).toHaveCount(0)
    await cachedWhole(page, (url) => convertPiece(new URL(url)))
    net.up()
    await failure.getByRole('button', { name: 'Try again' }).click()
    await expect(
      page
        .frameLocator('iframe[data-editor-kind="docs"]')
        .last()
        .locator('.gladoffice-file-menu-trigger'),
    ).toBeVisible({ timeout: 200_000 })
  })

  test.describe('without the service worker', () => {
    // the template's pictures are not in the worker's cache from the gallery's previews
    test.use({ serviceWorkers: 'block' })

    test('a picture cut mid-download leaves an empty frame and says so; the template opens whole again', async ({
      page,
    }) => {
      test.skip(sparseBuild, sparseNoPictures)
      await page.goto('/')
      await page
        .locator('.templates-section')
        .getByRole('link', { name: 'Website', exact: true })
        .click()
      const card = page
        .getByRole('dialog', { name: 'Template library' })
        .getByTestId('template-card')
        .first()
      await expect(card).toBeVisible()
      net.slow = [{ test: pictureFile, rate: 3_000 }]
      await useTemplate(card)
      await expect.poll(() => net.sendingNow(pictureFile, 1_000), { timeout: 60_000 }).toBe(true)
      net.goDownFiles(pictureFile)
      const frame = await designReady(page)
      await expect(frame.getByText(/Images that could not be downloaded: \d+\./)).toBeVisible({
        timeout: 60_000,
      })
      net.up()
      await closeActive(page)
      await openWebsiteTemplate(page)
      const again = await designReady(page)
      await expect(again.getByText(/Images that could not be downloaded: \d+\./)).toHaveCount(0)
    })
  })
})

test.describe('slow and flapping connections', () => {
  // the worker's own requests are not throttled with the page's (editor-download.spec.ts)
  test.use({ serviceWorkers: 'block' })
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== 'chromium', 'network emulation needs the DevTools protocol')
  })

  async function emulate(page: Page, context: BrowserContext) {
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.enable')
    return (offline: boolean, downloadThroughput = -1) =>
      cdp.send('Network.emulateNetworkConditions', {
        offline,
        latency: downloadThroughput > 0 ? 300 : 0,
        downloadThroughput,
        uploadThroughput: -1,
      })
  }
  const fill = (page: Page) =>
    page
      .locator('.editor-panel:not([hidden]) progress')
      .evaluate((element) => (element as HTMLProgressElement).value)

  test('at a few KB/s the editor download keeps moving past the 15 s limit, then opens', async ({
    page,
    context,
  }) => {
    const network = await emulate(page, context)
    await network(false, 20_000)
    await page.goto('/')
    await page.locator('.create-card.sheets').click()
    await expect(page.locator('.editor-panel:not([hidden]) progress')).toBeVisible()
    // the editor's files wait behind the page's own, then come in: no failure meanwhile
    await page.waitForTimeout(20_000)
    await expect(failurePanel(page)).toHaveCount(0)
    await expect.poll(() => fill(page), { timeout: 120_000 }).toBeGreaterThan(0)
    const share = await fill(page)
    await expect.poll(() => fill(page), { timeout: 60_000 }).toBeGreaterThan(share)
    await expect(failurePanel(page)).toHaveCount(0)
    await network(false)
    await editor(page, 'sheets')
  })

  test('a flapping connection ends in the editor or in Try again, never an endless spinner', async ({
    page,
    context,
  }) => {
    const network = await emulate(page, context)
    await network(false, 300_000)
    await page.goto('/')
    await page.locator('.create-card.sheets').click()
    for (let flap = 0; flap < 6; flap++) {
      await page.waitForTimeout(2000)
      await network(flap % 2 === 0, 300_000)
    }
    await network(false)
    const mounted = page.locator('.editor-panel:not([hidden]) .editor-loading')
    await expect
      .poll(async () => (await failurePanel(page).count()) > 0 || (await mounted.count()) === 0, {
        timeout: 60_000,
      })
      .toBe(true)
    if (await failurePanel(page).count())
      await failurePanel(page).getByRole('button', { name: 'Try again' }).click()
    await editor(page, 'sheets')
  })
})
