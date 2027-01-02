// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test'
import type { Editor } from '@tiptap/core'
import JSZip from 'jszip'
import { writeWav } from '../../packages/audio-core/src/wav'
import { withWavLabels } from '../../packages/audio-core/src/wav-labels'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import {
  closeActive,
  editor,
  fallbackFileApis,
  dropFile,
  goOffline,
  homeCardName,
  repoRoot,
  saveDownload,
} from './helpers'

/**
 * Run the shell as the installed app (iOS's Home Screen flag), which prefetches every
 * editor while idle on an unmetered connection (docs/spec/shell.md, No editor before the
 * first open); a browser tab downloads an editor only when it opens.
 */
async function asInstalledApp(page: Page) {
  await page.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, 'standalone', {
      configurable: true,
      get: () => true,
    }),
  )
}

/**
 * Waits until every URL of `required` has been fetched: a request of the page's (Firefox's
 * rel=prefetch fills the HTTP cache rather than Cache Storage; both serve immutable assets
 * offline), or a file the service worker holds, since Firefox and WebKit do not report the
 * worker's own fetches on the browser context.
 */
async function fetchedAll(page: Page, completed: Set<string>, required: string[]) {
  await expect
    .poll(
      async () => {
        const missing = required.filter((url) => !completed.has(url))
        if (!missing.length) return []
        const held = await page.evaluate(
          (urls) =>
            Promise.all(urls.map(async (url) => !!(await caches.match(url, { ignoreVary: true })))),
          missing,
        )
        return missing.filter((_, i) => !held[i])
      },
      { timeout: 60_000 },
    )
    .toEqual([])
}

/**
 * The installed app on Home, once it has fetched every file of the `kinds`' offline lists, taken
 * offline: the lists' URLs, or undefined where offline cannot be emulated.
 */
async function prefetchedThenOffline(
  page: Page,
  context: BrowserContext,
  browserName: string,
  ...kinds: string[]
): Promise<string[] | undefined> {
  await fallbackFileApis(page)
  await asInstalledApp(page)
  const completed = new Set<string>()
  context.on('requestfinished', (request) => completed.add(request.url()))
  await page.goto('/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
          once: true,
        }),
      )
  })
  const required = await page.evaluate(async (kinds) => {
    const manifest = (await (await fetch('editor-preload.json')).json()) as {
      editors: Record<string, string[]>
    }
    return kinds.flatMap((kind) =>
      manifest.editors[kind]!.map((path) => new URL(path, document.baseURI).href),
    )
  }, kinds)
  await fetchedAll(page, completed, required)
  await expect(page.locator('iframe')).toHaveCount(0)
  return (await goOffline(page, context, browserName)) ? required : undefined
}

test('loaded shell and editor reopen offline; service worker stores only build assets', async ({
  page,
  context,
  browserName,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
          once: true,
        }),
      )
  })
  await dropFile(
    page,
    'offline.md',
    Buffer.from('# Offline document\n\nKept in this browser.\n'),
    'text/markdown',
  )
  const frame = await editor(page, 'code')
  await expect(frame.locator('.cm-content').first()).toContainText('Offline document')
  // Wait until the service worker holds every chunk of this editor.
  await expect
    .poll(async () =>
      page.evaluate(async () => {
        const manifest = (await (await fetch('editor-preload.json')).json()) as {
          editors: { code: string[] }
        }
        const names = await caches.keys()
        const keys = new Set(
          (
            await Promise.all(
              names.map(async (name) =>
                (await (await caches.open(name)).keys()).map((request) => request.url),
              ),
            )
          ).flat(),
        )
        return manifest.editors.code
          .filter((path) => path.endsWith('.js'))
          .every((path) => keys.has(new URL(path, document.baseURI).href))
      }),
    )
    .toBe(true)
  const cached = await page.evaluate(async () => {
    const names = await caches.keys()
    return (
      await Promise.all(
        names.map(async (name) =>
          (await (await caches.open(name)).keys()).map((request) => request.url),
        ),
      )
    ).flat()
  })
  // build assets from our origin, and templates, pictures and fonts from the template,
  // picture and font sites when there are some
  const templateSite = process.env.GLADOFFICE_TEST_TEMPLATES_URL
  const pictureSites = process.env.GLADOFFICE_TEST_IMAGES_URL?.split(',').filter(Boolean) ?? []
  const fontSite = process.env.GLADOFFICE_TEST_FONTS_URL
  expect(
    cached.every(
      (url) =>
        (new URL(url).origin === new URL(page.url()).origin ||
          (!!templateSite && url.startsWith(templateSite)) ||
          pictureSites.some((site) => url.startsWith(site)) ||
          (!!fontSite && url.startsWith(fontSite))) &&
        !new URL(url).search,
    ),
  ).toBe(true)
  expect(cached.some((url) => url.endsWith('offline.md'))).toBe(false)
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  if (!(await goOffline(page, context, browserName))) return
  await page.reload()
  if (browserName === 'chromium') {
    // Chromium's network emulation does not carry navigator.onLine into a
    // document created while offline (a bare page shows the same). Re-apply it
    // so the shell's offline indicator is checked against a real offline state.
    await context.setOffline(false)
    await context.setOffline(true)
  }
  await expect(
    page.getByRole('heading', {
      name: 'One free office to rule them all. No account, no tracking',
    }),
  ).toBeVisible()
  await page
    .getByRole('button')
    .filter({ has: page.locator('.recent-file-name', { hasText: 'offline.md' }) })
    .click()
  const offline = await editor(page, 'code')
  await expect(offline.locator('.cm-content').first()).toContainText('Offline document')
  await expect(page.locator('#connection')).toHaveText('Offline')
})

test('an editor prefetched by the installed app can be opened for the first time offline', async ({
  page,
  context,
  browserName,
}) => {
  await fallbackFileApis(page)
  await asInstalledApp(page)
  const completed = new Set<string>()
  context.on('requestfinished', (request) => completed.add(request.url()))
  await page.goto('/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
          once: true,
        }),
      )
  })
  const required = await page.evaluate(async () => {
    const manifest = (await (await fetch('editor-preload.json')).json()) as {
      editors: { docs: string[] }
    }
    return manifest.editors.docs.map((path) => new URL(path, document.baseURI).href)
  })
  await fetchedAll(page, completed, required)
  // Reading cached editor.html does not execute its script. The bootstrap must
  // already be in the shell cache, before any editor frame has ever existed.
  const bootstrapCached = await page.evaluate(async () => {
    const response = await caches.match(new URL('editor.html', document.baseURI).href, {
      ignoreVary: true,
    })
    if (!response) return false
    // no DOMParser: the page's Trusted Types policy refuses one
    const [script] = /<script\b[^>]*\btype="module"[^>]*>/.exec(await response.text()) ?? []
    const source = /\bsrc="([^"]+)"/.exec(script ?? '')?.[1]
    return (
      !!source &&
      !!(await caches.match(new URL(source, document.baseURI).href, { ignoreVary: true }))
    )
  })
  expect(bootstrapCached).toBe(true)
  await expect(page.locator('iframe')).toHaveCount(0)
  if (!(await goOffline(page, context, browserName))) return
  await page.locator('.create-card.docs').click()
  const offline = await editor(page, 'docs')
  const text = offline.locator('.tiptap').first()
  await text.click()
  await page.keyboard.type('First open works offline')
  await expect(text).toContainText('First open works offline')
})

for (const item of [
  { kind: 'docs' as const, action: 'New Doc', ready: '.tiptap' },
  { kind: 'sheets' as const, action: 'New Sheet', ready: '#univer-container canvas' },
  { kind: 'slides' as const, action: 'New Slides', ready: '[data-slide-rail]' },
  { kind: 'code' as const, action: 'New Text', ready: '.cm-content' },
  // docs/spec/quality.md, Data safety: every editor opens offline after the first visit
  { kind: 'design' as const, action: 'New Design', ready: '[data-artboard-page]' },
  { kind: 'music' as const, action: 'New Score', ready: '.music-paper' },
]) {
  test(`${item.kind}: prefetched by the installed app, then created for the first time offline`, async ({
    page,
    context,
    browserName,
  }) => {
    if (!(await prefetchedThenOffline(page, context, browserName, item.kind))) return
    await page.getByRole('link', { name: homeCardName(item.action) }).click()
    const frame = await editor(page, item.kind)
    await expect(frame.locator(item.ready).first()).toBeVisible()
    await expect(page.locator('#notices [role="alert"]')).toHaveCount(0)
  })
}

// architecture.md, Service worker: the shell's late parts, the write guard among them, are precached
test('the first save to a picked file works offline in Docs', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'only Chromium has the file pickers')
  if (!(await prefetchedThenOffline(page, context, browserName, 'docs'))) return
  await page.evaluate(() =>
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async () =>
        (await navigator.storage.getDirectory()).getFileHandle('picked.docx', { create: true }),
    }),
  )
  await page.getByRole('link', { name: homeCardName('New Doc') }).click()
  const frame = await editor(page, 'docs')
  const text = frame.locator('.tiptap').first()
  await text.click()
  await page.keyboard.type('Saved without a network')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+s')
  const saved = () =>
    page.evaluate(async () => {
      const root = await navigator.storage.getDirectory()
      const handle = await root.getFileHandle('picked.docx').catch(() => null)
      return handle && [...new Uint8Array(await (await handle.getFile()).arrayBuffer())]
    })
  await expect.poll(async () => (await saved())?.length ?? 0).toBeGreaterThan(0)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
  const zip = await JSZip.loadAsync((await saved())!)
  expect(await zip.file('word/document.xml')!.async('string')).toContain('Saved without a network')
})

// docs/spec/audio.md, Budgets: the on-use parts and the encode Worker's own parts offline
test("Audio opened once online shows a WAV's labels and saves it as FLAC, MP3 and Ogg offline", async ({
  page,
  context,
  browserName,
}, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
          once: true,
        }),
      )
  })
  await page.locator('.create-card.audio').click()
  await expect(page.locator('.editor-page[data-editor-kind="audio"]')).toBeVisible()
  const required = await page.evaluate(async () => {
    const manifest = (await (await fetch('editor-preload.json')).json()) as {
      editors: Record<string, string[]>
    }
    return manifest.editors.audio!.filter((path) => /\.(?:js|wasm)$/.test(path))
  })
  for (const part of [
    /\/write-guard-[^/]+\.js$/,
    /\/LabelStrip-[^/]+\.js$/,
    /\/sound-tags-[^/]+\.js$/,
    /\/mp3-[^/]+\.js$/,
    /\/rusty_mp3-[^/]+\.wasm$/,
    /\/project-media-[^/]+\.js$/,
    /\/ask-bitrate-[^/]+\.js$/,
    /\/ogg-opus-[^/]+\.js$/,
    /\/opus-config-[^/]+\.js$/,
  ])
    expect(
      required.some((path) => part.test(path)),
      String(part),
    ).toBe(true)
  // the service worker holds every file of Audio's offline copy
  await expect
    .poll(
      async () =>
        page.evaluate(async (paths) => {
          const keys = new Set(
            (
              await Promise.all(
                (await caches.keys()).map(async (name) =>
                  (await (await caches.open(name)).keys()).map((request) => request.url),
                ),
              )
            ).flat(),
          )
          return paths.every((path) => keys.has(new URL(path, document.baseURI).href))
        }, required),
      { timeout: 60_000 },
    )
    .toBe(true)
  await closeActive(page)
  if (!(await goOffline(page, context, browserName))) return
  const rate = 44100
  const tone = Float32Array.from(
    { length: rate },
    (_, i) => 0.4 * Math.sin((2 * Math.PI * 440 * i) / rate),
  )
  const wav = withWavLabels(writeWav([tone], rate), [
    { id: 'l1', at: rate / 4, end: rate / 4, text: 'Verse' },
  ])
  await dropFile(page, 'labelled.wav', Buffer.from(wav), 'audio/wav')
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="audio"]')
  await expect(root.locator('.au-labels')).toContainText('Verse')
  const { bytes } = await saveDownload(page, testInfo, 'labelled.flac', 'flac')
  expect(bytes.subarray(0, 4).toString('latin1')).toBe('fLaC')
  // the encode Worker's MP3 encoder and its WebAssembly
  const mp3 = (await saveDownload(page, testInfo, 'labelled.mp3', 'mp3')).bytes
  expect(mp3.subarray(0, 3).toString('latin1') === 'ID3' || mp3[0] === 0xff).toBe(true)
  // the page's Ogg Opus check, mix-down and encoder
  const ogg = (await saveDownload(page, testInfo, 'labelled.ogg', 'ogg')).bytes
  expect(ogg.subarray(0, 4).toString('latin1')).toBe('OggS')
  await expect(page.locator('#notices [role="alert"]')).toHaveCount(0)
})

// docs/spec/shell.md, Idle preload of the main editors: a worker's own lazy parts
test('a compressed MusicXML file opens for the first time offline once the installed app prefetched Music', async ({
  page,
  context,
  browserName,
}) => {
  const required = await prefetchedThenOffline(page, context, browserName, 'music')
  if (!required) return
  // the import Worker and the ZIP checks it loads with the first .mxl are on the list
  expect(required.some((url) => /\/import-worker-[^/]+\.js$/.test(url))).toBe(true)
  await dropFile(
    page,
    'lc6019054.mxl',
    readFileSync(
      resolve(repoRoot, 'packages/music-core/tests/fixtures/musicxml/openscore/lc6019054.mxl'),
    ),
    'application/vnd.recordare.musicxml',
  )
  const frame = await editor(page, 'music')
  await expect(frame.locator('.music-paper').first()).toBeVisible()
  await expect(page.locator('#notices [role="alert"]')).toHaveCount(0)
})

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

// docs/spec/shell.md, Idle preload of the main editors: the .docx save worker imports its
// field check and OOXML repair on every save, which must be in Docs' offline copy
test("a first offline DOCX save finds the save worker's own lazy chunks in the offline copy", async ({
  page,
  context,
  browserName,
}, testInfo) => {
  if (!(await prefetchedThenOffline(page, context, browserName, 'docs'))) return
  await page.getByRole('link', { name: homeCardName('New Doc') }).click()
  const frame = await editor(page, 'docs')
  const text = frame.locator('.tiptap').first()
  await text.click()
  await page.keyboard.type('Saved offline for the first time')
  await expect(text).toContainText('Saved offline for the first time')
  const { bytes } = await saveDownload(page, testInfo, 'offline.docx', 'docx')
  expect(bytes.subarray(0, 2).toString('latin1')).toBe('PK')
  const { strFromU8, unzipSync } = await import('fflate')
  const body = strFromU8(unzipSync(new Uint8Array(bytes))['word/document.xml']!)
  expect(body).toContain('Saved offline for the first time')
  await expect(page.locator('#notices [role="alert"]')).toHaveCount(0)
})

// docs/spec/shell.md, Idle preload of the main editors: the Worker that reads Markdown loads its
// editor on use, and Code the colours of Markdown
test('a Markdown file opens as text and as a document for the first time offline', async ({
  page,
  context,
  browserName,
}) => {
  if (!(await prefetchedThenOffline(page, context, browserName, 'code', 'docs'))) return
  await dropFile(page, 'notes.md', Buffer.from('# Plan\n\n- [x] first\n'), 'text/markdown')
  const code = await editor(page, 'code')
  await expect(code.locator('.cm-line').first()).toHaveText('# Plan')
  await expect(code.locator('.cm-line').first().locator('span').first()).toBeVisible()
  await page
    .locator('[data-editor-strip="markdown"]')
    .getByRole('button', { name: 'Edit as a document' })
    .click()
  const text = (await editor(page, 'docs')).locator('.editor-scroll .tiptap').first()
  await expect(text.locator('h1')).toHaveText('Plan')
  await expect(text).toContainText('first')
  await expect(page.locator('#notices [role="alert"]')).toHaveCount(0)
})

// docs/spec/shell.md, Idle preload of the main editors: the Workers that open a file load their
// TIFF decoder on use
test('a .docx with a TIFF picture opens for the first time offline', async ({
  page,
  context,
  browserName,
}) => {
  if (!(await prefetchedThenOffline(page, context, browserName, 'docs'))) return
  const main = 'http://schemas.openxmlformats.org/drawingml/2006'
  const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const size = 'cx="914400" cy="914400"'
  const picture =
    `<pic:pic xmlns:pic="${main}/picture"><pic:nvPicPr><pic:cNvPr id="1" name="P"/><pic:cNvPicPr/>` +
    `</pic:nvPicPr><pic:blipFill><a:blip xmlns:r="${office}" r:embed="rIdTiff"/></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm>` +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>'
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:r><w:t>Scan</w:t></w:r><w:r><w:drawing>' +
      `<wp:inline xmlns:wp="${main}/wordprocessingDrawing"><wp:extent ${size}/>` +
      `<wp:docPr id="1" name="P"/><a:graphic xmlns:a="${main}/main">` +
      `<a:graphicData uri="${main}/picture">${picture}</a:graphicData></a:graphic></wp:inline>` +
      '</w:drawing></w:r></w:p>',
    extraRels: `<Relationship Id="rIdTiff" Type="${office}/image" Target="media/scan.tiff"/>`,
    binaryParts: [
      {
        path: 'word/media/scan.tiff',
        base64: readFileSync(
          resolve(repoRoot, 'packages/image-editor/tests/fixtures/tiny-lzw.tif'),
        ).toString('base64'),
        extension: 'tiff',
        contentType: 'image/tiff',
      },
    ],
  })
  await dropFile(page, 'scan.docx', bytes, DOCX_MIME)
  const text = (await editor(page, 'docs')).locator('.editor-scroll .tiptap').first()
  await expect(text).toContainText('Scan')
  await expect(text.locator('img[src^="data:image/png"]')).toHaveJSProperty('naturalWidth', 4)
  await expect(page.locator('#notices [role="alert"]')).toHaveCount(0)
})

test('a .pptx with a TIFF picture opens for the first time offline', async ({
  page,
  context,
  browserName,
}) => {
  if (!(await prefetchedThenOffline(page, context, browserName, 'slides'))) return
  const deck = resolve(repoRoot, 'packages/pptx-artboard/tests/fixtures/group-tiff.pptx')
  await dropFile(
    page,
    'scan.pptx',
    readFileSync(deck),
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  )
  const frame = await editor(page, 'slides')
  const picture = frame.locator(
    '[data-artboard-page]:not([data-page-thumb] *) [data-el-type="image"] img',
  )
  await expect(picture).toHaveJSProperty('naturalWidth', 2)
  await expect(page.locator('#notices [role="alert"]')).toHaveCount(0)
})

// docs/spec/docs-source-roundtrip.md, A field more never refuses
test('a .docx with a copied field saves for the first time offline', async ({
  page,
  context,
  browserName,
}, testInfo) => {
  if (!(await prefetchedThenOffline(page, context, browserName, 'docs'))) return
  const run = (inner: string) => `<w:r>${inner}</w:r>`
  const mark = (type: string) => run(`<w:fldChar w:fldCharType="${type}"/>`)
  const bytes = await buildDocx({
    bodyXml: `<w:p>${run('<w:t xml:space="preserve">Dear </w:t>')}${mark('begin')}${run(
      '<w:instrText xml:space="preserve"> MERGEFIELD Name </w:instrText>',
    )}${mark('separate')}${run('<w:t>Ann</w:t>')}${mark('end')}</w:p>`,
  })
  await dropFile(page, 'letter.docx', bytes, DOCX_MIME)
  const text = (await editor(page, 'docs')).locator('.editor-scroll .tiptap').first()
  await expect(text).toHaveText('Dear Ann')
  await text.evaluate(() => {
    const { view, state } = (window as Window & { __gladofficeDocs?: { editor: Editor } })
      .__gladofficeDocs!.editor
    view.dispatch(state.tr.insert(state.doc.content.size, state.doc.child(0)))
  })
  await expect(text).toHaveText('Dear AnnDear Ann')
  const saved = await saveDownload(page, testInfo, 'letter-offline.docx', 'docx')
  const { strFromU8, unzipSync } = await import('fflate')
  const body = strFromU8(unzipSync(new Uint8Array(saved.bytes))['word/document.xml']!)
  expect(body.split('MERGEFIELD Name')).toHaveLength(3)
  await expect(page.locator('#notices [role="alert"]')).toHaveCount(0)
})

// the workers of its open and save, the show, and the page's PowerPoint code, which reads the
// picture for the save worker, are in Slides' offline list (kind-build-rules.ts)
test('a .pptx opens, presents and saves with a new picture for the first time offline', async ({
  page,
  context,
  browserName,
}, testInfo) => {
  if (!(await prefetchedThenOffline(page, context, browserName, 'slides'))) return
  const deck = resolve(repoRoot, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx')
  await dropFile(
    page,
    'review.pptx',
    readFileSync(deck),
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  )
  const frame = await editor(page, 'slides')
  await expect(frame.getByText('Q3 Business Review').first()).toBeVisible()
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  await expect(frame.locator('[data-show-ink]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(frame.locator('[data-show-ink]')).toHaveCount(0)

  const pictures = frame.locator(
    '[data-artboard-page]:not([data-page-thumb] *) [data-el-type="image"]',
  )
  const before = await pictures.count()
  await frame.getByRole('button', { name: 'Uploads', exact: true }).first().click()
  const uploads = frame.locator('[aria-label="Uploads"]')
  await uploads
    .locator('[data-uploads-input]')
    .setInputFiles(resolve(repoRoot, 'apps/web/public/icon-192.png'))
  await uploads.locator('[role="button"][draggable="true"]').first().click()
  await expect(pictures).toHaveCount(before + 1)
  const { bytes } = await saveDownload(page, testInfo, 'review.pptx', 'pptx')
  const { unzipSync } = await import('fflate')
  const media = (file: Uint8Array) =>
    Object.keys(unzipSync(file)).filter((name) => /^ppt\/media\/./.test(name)).length
  expect(media(new Uint8Array(bytes))).toBe(media(new Uint8Array(readFileSync(deck))) + 1)
  await expect(page.locator('#notices [role="alert"]')).toHaveCount(0)
})

// the exporter comes while idle after the opening (kind-build-rules.ts, artboardLikely), its
// slide size and package code on use: all are in the offline copy
test('a new deck exports to PowerPoint for the first time offline', async ({
  page,
  context,
  browserName,
}, testInfo) => {
  if (!(await prefetchedThenOffline(page, context, browserName, 'slides'))) return
  await page.getByRole('link', { name: homeCardName('New Slides') }).click()
  const frame = await editor(page, 'slides')
  await expect(frame.locator('[data-slide-rail]').first()).toBeVisible()
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.locator('[data-command="export.pptx"]').click()
  const next = page.waitForEvent('download')
  await dialog.locator('[data-command="dialog.export.Export"]').click()
  const file = await next
  const path = testInfo.outputPath('deck.pptx')
  await file.saveAs(path)
  const { unzipSync } = await import('fflate')
  expect(Object.keys(unzipSync(readFileSync(path)))).toContain('ppt/slides/slide1.xml')
  await expect(page.locator('#notices [role="alert"]')).toHaveCount(0)
})

// docs/spec/docs-model3d.md, Laziness and budgets: the 3D passes of a .docx's open and save,
// and the stale check of a shown 3D picture, are in Docs' offline copy; three.js is not, so a
// stale poster stays as it is offline. The fixture is docs-core's own save of a picture made by
// packages/docs-core/tests/model3d-helpers.ts (`pictureNode`, its tiny GLB), with a raster
const model3dDocx = readFileSync(resolve(repoRoot, 'e2e/fixtures/docs/model3d-picture.docx'))
for (const poster of ['drawn for its camera', 'stale'] as const) {
  test(`a .docx with a 3D picture whose poster is ${poster} opens and saves for the first time offline`, async ({
    page,
    context,
    browserName,
  }, testInfo) => {
    if (!(await prefetchedThenOffline(page, context, browserName, 'docs'))) return
    const { strFromU8, strToU8, unzipSync, zipSync } = await import('fflate')
    let bytes = new Uint8Array(model3dDocx)
    if (poster === 'stale') {
      const files = unzipSync(bytes)
      files['word/document.xml'] = strToU8(
        strFromU8(files['word/document.xml']!).replace(/<am3d:raster\b.*?<\/am3d:raster>/s, ''),
      )
      bytes = zipSync(files)
    }
    // a failed lazy load offline would reload the page (stale-build.ts)
    await page.evaluate(() => Object.assign(window, { notReloaded: true }))
    await dropFile(page, 'model3d-picture.docx', bytes, DOCX_MIME)
    const frame = await editor(page, 'docs')
    await expect(frame.locator('.tiptap').first()).toContainText('A document with a 3D picture')
    await expect(frame.locator('img.doc-protected-img').first()).toHaveAttribute(
      'src',
      /^data:image\/png;base64,/,
    )
    // in the text: a click on the picture would select it, and typing would replace it
    await frame.getByText('A document with a 3D picture').click()
    await page.keyboard.press('End')
    await page.keyboard.type(' saved offline')
    const saved = await saveDownload(page, testInfo, 'model3d-offline.docx', 'docx')
    const body = strFromU8(unzipSync(new Uint8Array(saved.bytes))['word/document.xml']!)
    expect(body).toContain('saved offline')
    expect(body).toContain('<am3d:model3d r:embed=')
    expect(await page.evaluate(() => (window as { notReloaded?: boolean }).notReloaded)).toBe(true)
    await expect(page.locator('#notices [role="alert"]')).toHaveCount(0)
  })
}

// the lazy parts of the image editor and the viewers (kind-build-rules.ts: imageLikely,
// imageOnUse, ebookLikely, videoLikely, viewerOnUse), in their offline lists
const samples = resolve(repoRoot, 'e2e/fixtures/conversion-matrix')
const pictures = resolve(repoRoot, 'packages/image-editor/tests/fixtures')
const pageOf = (page: Page, kind: string) =>
  page.locator(`.editor-panel:not([hidden]) .editor-page[data-editor-kind="${kind}"]`)

// its conversion to a workbook is in the shell's own late code (config/static-output.ts)
test('an Excel template opens as a workbook for the first time offline', async ({
  page,
  context,
  browserName,
}) => {
  if (!(await prefetchedThenOffline(page, context, browserName, 'sheets'))) return
  const blank = readFileSync(resolve(repoRoot, 'fixtures/blank/blank.xlsx'))
  await dropFile(page, 'Budget.xltx', blank, '')
  const sheet = await editor(page, 'sheets')
  await expect(sheet.locator('#univer-container canvas').first()).toBeVisible()
  await expect(page.locator('#notices [role="alert"]')).toHaveCount(0)
})

test("image: a new picture's start card shows for the first time offline", async ({
  page,
  context,
  browserName,
}) => {
  if (!(await prefetchedThenOffline(page, context, browserName, 'image'))) return
  await page.locator('.create-card.image').click()
  await expect(pageOf(page, 'image').locator('[data-pe-start]')).toBeVisible()
  await expect(page.locator('#notices [role="alert"]')).toHaveCount(0)
})

for (const item of [
  {
    kind: 'image',
    file: `${samples}/viewers/anim.gif`,
    type: 'image/gif',
    ready: '[data-pe-frames]',
    what: 'an animated GIF opens with its frame strip',
  },
  // the formats Worker's PSD and TIFF readers (kind-build-rules.ts, imageWorkerParts)
  {
    kind: 'image',
    file: `${pictures}/layers.psd`,
    type: 'image/vnd.adobe.photoshop',
    ready: '[data-pe-canvas]',
    what: 'a PSD opens',
  },
  {
    kind: 'image',
    file: `${pictures}/tiny-lzw.tif`,
    type: 'image/tiff',
    ready: '[data-pe-canvas]',
    what: 'a TIFF opens',
  },
  {
    kind: 'ebook',
    file: `${samples}/matrix.epub`,
    type: 'application/epub+zip',
    ready: 'foliate-view',
    what: 'an EPUB opens',
  },
  {
    kind: 'video',
    file: `${samples}/viewers/clip.mp4`,
    type: 'video/mp4',
    ready: 'video',
    what: 'a video opens',
  },
  // every other viewer's own lazy parts (kind-build-rules.ts, viewerOnUse)
  {
    kind: 'archive',
    file: `${samples}/matrix.tgz`,
    type: 'application/gzip',
    ready: '[data-viewer-content] >> text=readme.txt',
    what: 'a tar.gz opens',
  },
  {
    kind: 'font',
    file: `${samples}/viewers/matrix.otf`,
    type: 'font/otf',
    ready: '[data-viewer-content] > *',
    what: 'a font opens',
  },
  {
    kind: 'email',
    file: `${samples}/viewers/mail.eml`,
    type: 'message/rfc822',
    ready: '[data-viewer-content] >> text=Quarterly café report',
    what: 'an email opens',
  },
  {
    kind: 'calendar',
    file: `${samples}/matrix.ics`,
    type: 'text/calendar',
    ready: '[data-viewer-content] >> text=Matrix Review',
    what: 'a calendar opens',
  },
  {
    kind: 'notebook',
    file: `${samples}/matrix.ipynb`,
    type: 'application/x-ipynb+json',
    ready: '[data-viewer-content] >> text=Matrix Notebook',
    what: 'a notebook opens',
  },
  {
    kind: 'model',
    file: `${samples}/viewers/cube.glb`,
    type: 'model/gltf-binary',
    ready: '[data-mv-triangles]',
    what: 'a 3D model opens',
  },
  {
    kind: 'paged',
    file: resolve(repoRoot, 'packages/djvu/tests/fixtures/bundle.djvu'),
    type: 'image/vnd.djvu',
    ready: '.pv-page canvas',
    what: 'a DjVu file opens',
  },
  {
    kind: 'cad',
    file: `${samples}/matrix.dxf`,
    type: 'image/vnd.dxf',
    ready: '[data-cad-view]',
    what: 'a DXF drawing opens',
  },
  {
    kind: 'hex',
    file: 'mystery.xyz',
    bytes: Buffer.alloc(512, 0x07),
    type: '',
    ready: '[data-hex-row]',
    what: 'an unknown file opens as hex',
  },
]) {
  test(`${item.kind}: ${item.what} for the first time offline`, async ({
    page,
    context,
    browserName,
  }) => {
    if (!(await prefetchedThenOffline(page, context, browserName, item.kind))) return
    const bytes = item.bytes ?? readFileSync(item.file)
    await dropFile(page, basename(item.file), bytes, item.type)
    await expect(pageOf(page, item.kind).locator(item.ready).first()).toBeAttached({
      timeout: 30_000,
    })
    await expect(page.locator('.editor-panel:not([hidden]) .editor-error')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: /^Could not open/ })).toHaveCount(0)
    await expect(page.locator('#notices [role="alert"]')).toHaveCount(0)
  })
}

// the formats Worker's encoders, AVIF's with its WebAssembly (kind-build-rules.ts, imageWorkerParts)
for (const item of [
  {
    name: 'AVIF',
    format: 'avif',
    signed: (bytes: Buffer) => bytes.subarray(4, 12).toString('latin1') === 'ftypavif',
  },
  {
    name: 'an indexed PNG',
    format: 'png',
    // the shared Select: its trigger opens the list, a row picks
    choose: async (card: Locator) => {
      await card.locator('[data-pe-save-colors]').click()
      await card.locator('[role="option"][data-value="64"]').click()
    },
    // colour type 3: a palette
    signed: (bytes: Buffer) => bytes.subarray(1, 4).toString('latin1') === 'PNG' && bytes[25] === 3,
  },
  {
    name: 'a lossless WebP',
    format: 'webp',
    choose: (card: Locator) => card.locator('[data-pe-save-lossless]').check(),
    signed: (bytes: Buffer) => bytes.subarray(12, 16).toString('latin1') === 'VP8L',
  },
]) {
  test(`image: Save As ${item.name} works for the first time offline`, async ({
    page,
    context,
    browserName,
  }, testInfo) => {
    if (!(await prefetchedThenOffline(page, context, browserName, 'image'))) return
    await dropFile(page, 'tiny-lzw.tif', readFileSync(`${pictures}/tiny-lzw.tif`), 'image/tiff')
    await expect(pageOf(page, 'image').locator('[data-pe-canvas]').first()).toBeAttached({
      timeout: 30_000,
    })
    const { bytes } = await saveDownload(
      page,
      testInfo,
      `tiny.${item.format}`,
      item.format,
      undefined,
      item.choose,
    )
    expect(item.signed(bytes)).toBe(true)
    await expect(page.locator('#notices [role="alert"]')).toHaveCount(0)
  })
}
