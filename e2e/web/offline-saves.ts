// SPDX-License-Identifier: Apache-2.0
// Saves with the line cut, over the build's own table (apps/web/src/save-code.ts; docs/spec/
// shell.md, Idle preload of the main editors): each kind opens a document, has what it fetches
// while idle, loses the line, and then edits it, keeps a recovery copy and saves in each format,
// by Save and by Save As, whose edit is read back. offline-saves.spec.ts runs one format a kind on every push,
// offline-saves.nightly.spec.ts the others; bad-networks.spec.ts shares the helpers.
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { decodeTextAs } from '@gladoffice/platform'
import { encodeText } from '@gladoffice/platform/text-legacy'
import { createDocument } from '../../packages/artboard/src/utils/factory'
import { readAnnotations } from '../../apps/pdf/src/engine/pdfium/annots'
import { openWithChoices } from '../../apps/web/src/open-with-choices'
import { saveCode } from '../../apps/web/src/save-code'
import { writeWav } from '../../packages/audio-core/src/wav'
import { withWavLabels } from '../../packages/audio-core/src/wav-labels'
import {
  convertDocument,
  readDocument,
  writeDocument,
} from '../../packages/subtitles-core/src/document'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import conversions from '@gladoffice/platform/conversions.json' with { type: 'json' }
import { gladBytes } from './glad-file'
import {
  closeActive,
  converterManifest,
  dropFile,
  editor,
  fallbackFileApis,
  fileMenuItem,
  imageToolReady,
  lanePort,
  measure,
  menuEntries,
  pickMenu,
  recoveryBytes,
  repoRoot,
  saveDownload,
  testDist,
  type EditorRoot,
} from './helpers'
import { browserWritesWebp } from './helpers/webp'
import { TestNetwork } from './net-host'
import { inspectPdf, samplePdf } from './pdf-helpers'
import { PRESENTATION, pptxVariant } from './pptx-variant'
import { cell } from './sheets-helpers'

type SavingKind = keyof typeof saveCode

const port = Number(process.env.GLADOFFICE_TEST_NET_PORT ?? lanePort(40))
/** the origin the main site is served on, with a line a test can cut */
export const main = `http://127.0.0.1:${port}`

const preload = (() => {
  try {
    return JSON.parse(readFileSync(join(testDist, 'editor-preload.json'), 'utf8'))
  } catch {
    return undefined
  }
})()
/** whether there is a production build to serve */
export const built = !!preload
type List = 'editors' | 'opening' | 'likely' | 'onUse' | 'save'
/** what an opened editor of `kind` fetches while idle: `likely`, its `save` first, then `onUse` */
export const listed = (list: List, kind: string): string[] => preload?.[list][kind] ?? []

export async function controlledShell(page: Page) {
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

/** The line drops once the browser has what `lists` name for `kind`. */
export async function lostOnceFetched(
  page: Page,
  net: TestNetwork,
  kind: string,
  lists: List[] = ['save'],
) {
  const files = lists.flatMap((list) => listed(list, kind))
  expect(files.length).toBeGreaterThan(0)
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

export async function save(page: Page) {
  const next = page.waitForEvent('download', { timeout: 120_000 })
  await page.keyboard.press('ControlOrMeta+s')
  return next
}

export async function editA1(page: Page, frame: FrameLocator, value: string) {
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  await page.keyboard.type(value)
  await page.keyboard.press('Enter')
  await expect.poll(() => cell(frame, 'A1')).toBe(value)
}

/** the text of a file, of every part of one that is a zip */
export function textOf(bytes: Uint8Array): string {
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b
  return zip
    ? Object.values(unzipSync(bytes))
        .map((part) => strFromU8(part))
        .join()
    : Buffer.from(bytes).toString()
}

const words = 'Typed offline'
const hasWords = (bytes: Uint8Array) => textOf(bytes).includes(words)
const notices = (page: Page) => page.locator('#notices [role="alert"]')

/** the font list of the shell's Save As dialog, which the service worker keeps with the shell */
const ofTheShell = /^assets\/(?:FontScopeChoice|embed-strings)-/

/** The file a save answers with, or at once the app's reason, which names a part that is missing. */
const orRefused = <T>(page: Page, strays: Set<string>, file: Promise<T>): Promise<T> =>
  Promise.race([
    file,
    notices(page)
      .first()
      .waitFor({ timeout: 200_000 })
      .then(async () => {
        const reason = await notices(page).first().innerText()
        throw new Error(`refused: ${reason}; in no list of a save: ${[...strays].join(' ')}`)
      }),
  ])

/** a document to edit; `saveAs`, where it is of another format, the type to choose in Save As */
interface Sample {
  name: string
  bytes: Uint8Array
  saveAs?: string
}
interface OfflineSave {
  sample: (format: string) => Sample | Promise<Sample>
  edit: (page: Page, root: EditorRoot, format: string) => Promise<void>
  /** whether a recovery copy has the edit, and a saved file where `saved` does not say */
  holds: (bytes: Uint8Array) => boolean | Promise<boolean>
  /** the recovery copy's name where it is not the document's */
  copyName?: (name: string) => string
  /** opens the saved file again where its bytes do not tell */
  saved?: (page: Page, file: Sample) => Promise<void>
}

const targetsOf = (kind: string) =>
  conversions.kinds
    .find((entry) => entry.kind === kind)!
    .targets.filter(({ via }) => via !== 'export')
/** `base`, itself for its own format and through Save As for another */
const from = (kind: string, base: Sample, format: string): Sample =>
  base.name.endsWith(`.${format}`)
    ? base
    : {
        ...base,
        saveAs:
          targetsOf(kind).find(({ id, ext }) => id === format || ext === format)?.id ?? format,
      }
const text = (name: string, content: string): Sample => ({ name, bytes: Buffer.from(content) })
const fixture = (path: string): Sample => ({
  name: path.split('/').pop()!,
  bytes: readFileSync(resolve(repoRoot, path)),
})

const chinese = '城市和人口\n东京有三千七百万人。这是一个简体中文的文本文件。\n'
const inGbk = (name: string, content = chinese): Sample => ({
  name,
  bytes: encodeText(content, 'gb18030', false)!,
})

/** the data formats of Code & Text by their Save As type, each as text that has the edit */
const data: Record<string, string> = {
  json: `[{"name": "${words}"}]`,
  srt: `1\n00:00:01,000 --> 00:00:02,000\n${words}\n`,
  vtt: `WEBVTT\n\n00:01.000 --> 00:02.000\n${words}\n`,
  yaml: `- name: ${words}\n`,
}
const dataSource = (format: string) => ({ srt: 'vtt', vtt: 'srt', json: 'yaml' })[format] ?? 'json'
/** what is typed to be saved as `format`; a TOML file is an object, never a list */
const dataFor = (format: string) =>
  format === 'toml' ? `{"name": "${words}"}` : data[dataSource(format)]!
const converted = (format: string) =>
  format !== 'encoding' && targetsOf('code').some(({ ext }) => ext === format)

const vba = 'macroEnabled.main+xml'
const artboard = {
  async edit(page: Page, root: EditorRoot) {
    await root.locator('.artboard-viewport').click({ position: { x: 10, y: 10 } })
    await page.keyboard.press('t')
    const typed = root.locator('.artboard-page-shell [data-artboard-page] .text-editing')
    await expect(typed).toBeFocused()
    await page.keyboard.type(words)
    await expect(typed).toHaveText(words)
    await page.keyboard.press('Escape')
  },
  holds: hasWords,
}
const blank = createDocument({ width: 1280, height: 720 })

/** the brightest channel in the middle of the picture, which is the canvas's middle too */
const middle = (root: EditorRoot) =>
  root.locator('[data-pe-canvas]').evaluate((node) => {
    const canvas = node as HTMLCanvasElement
    const [x, y] = [canvas.width >> 1, canvas.height >> 1]
    return Math.max(...canvas.getContext('2d')!.getImageData(x, y, 1, 1).data.slice(0, 3))
  })

const activeTab = (page: Page) => page.locator('.tab[aria-selected="true"]')
/** a saved file in a tab of its own, not the one it was saved from */
async function reopened(page: Page, kind: SavingKind, name: string, bytes: Uint8Array) {
  await dropFile(page, name, bytes, '')
  await expect(activeTab(page)).toContainText(name)
  return editor(page, kind)
}

const offlineSaves: Partial<Record<SavingKind, OfflineSave>> = {
  docs: {
    async sample(format) {
      if (format === 'encoding') return inGbk('cities.txt')
      if (/^(?:txt|md|markdown)$/.test(format)) return text(`letter.${format}`, 'Dear Ann\n')
      if (/^html?$/.test(format)) return text(`letter.${format}`, '<p>Dear Ann</p>')
      const bytes = await buildDocx({ bodyXml: '<w:p><w:r><w:t>Dear Ann</w:t></w:r></w:p>' })
      return from('docs', { name: 'letter.docx', bytes }, format)
    },
    async edit(page, root) {
      await root.locator('.editor-scroll .tiptap').first().click()
      await page.keyboard.type(words)
    },
    holds: hasWords,
  },
  sheets: {
    sample(format) {
      if (format === 'encoding') return inGbk('cities.csv')
      if (format === 'csv') return text('people.csv', 'Name,Total\nAnn,3\n')
      if (format === 'tsv') return text('people.tsv', 'Name\tTotal\nAnn\t3\n')
      if (format === 'json') return text('people.json', '[{"Name": "Ann", "Total": 3}]')
      if (format === 'xlsm') return fixture('apps/sheets/fixtures/compatibility-macro.xlsm')
      return from('sheets', fixture('apps/sheets/fixtures/compatibility-basic.xlsx'), format)
    },
    async edit(page, root) {
      await editA1(page, root as FrameLocator, words)
    },
    // a text file's copy is a workbook
    copyName: (name) => name.replace(/\.(?:csv|tsv|json)$/, '.xlsx'),
    holds: hasWords,
  },
  slides: {
    ...artboard,
    sample(format) {
      if (format === 'pptm') {
        const parts = { 'ppt/vbaProject.bin': new Uint8Array([0xcc, 0x61]) }
        const type = `application/vnd.ms-powerpoint.presentation.${vba}`
        return { name: 'talk.pptm', bytes: pptxVariant(type, parts) }
      }
      const show = 'application/vnd.openxmlformats-officedocument.presentationml.slideshow.main+xml'
      if (format === 'ppsx') return { name: 'talk.ppsx', bytes: pptxVariant(show) }
      if (format === 'pptx') return { name: 'talk.pptx', bytes: pptxVariant(PRESENTATION) }
      return from(
        'slides',
        { name: 'talk.glad', bytes: gladBytes({ ...blank, kind: 'deck' }) },
        format,
      )
    },
  },
  design: { ...artboard, sample: () => ({ name: 'poster.glad', bytes: gladBytes(blank) }) },
  pdf: {
    sample: () => ({ name: 'sample.pdf', bytes: readFileSync(samplePdf) }),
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
  code: {
    sample(format) {
      if (format === 'encoding') return inGbk('cities.txt')
      if (!converted(format)) return text(`notes.${format}`, 'First line\n')
      const name = `notes.${dataSource(format)}`
      return from('code', text(name, dataFor(format).replace(words, 'Ann')), format)
    },
    async edit(page, root, format) {
      await root.locator('.cm-content').click()
      if (converted(format)) {
        await page.keyboard.press('ControlOrMeta+a')
        await page.keyboard.insertText(dataFor(format))
      } else await page.keyboard.type(words)
      if (format !== 'encoding') return
      await root.locator('.code-encoding-picker').click()
      await root.locator('.code-status-menu [data-group="save"] [data-value="gb18030"]').click()
      await expect(root.locator('.code-encoding-picker')).toHaveText('GBK')
    },
    holds: hasWords,
  },
  music: {
    sample: () => fixture('fixtures/music/morning-light.gladmusic'),
    async edit(_page, root) {
      const melody = root.locator('.music-track[data-track="melody"]')
      await melody.locator('.music-track-name').dblclick()
      await melody.locator('.music-track-name-input').fill(words)
      await melody.locator('.music-track-name-input').press('Enter')
    },
    holds: hasWords,
  },
  image: {
    // above 256 px, so that it opens with the Brush, not in Pixel art mode
    sample: (format) => from('image', fixture('apps/web/public/icon-512.png'), format),
    // a stroke across, in the brush's black; on a layer of its own but for a PNG, which stays flat
    async edit(page, root, format) {
      if (format !== 'png') await root.locator('[data-pe-new-layer]').click()
      await imageToolReady(root as Locator, 'brush')
      await expect.poll(() => middle(root)).toBeGreaterThan(100)
      const box = await measure(root.locator('[data-pe-canvas]'))
      const y = box.y + box.height / 2
      await page.mouse.move(box.x + box.width * 0.1, y)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width * 0.9, y, { steps: 12 })
      await page.mouse.up()
      await expect.poll(() => middle(root)).toBeLessThan(50)
    },
    // a copy with layers is a PSD
    holds: (bytes) => /^(?:8BPS|\x89PNG)/.test(Buffer.from(bytes).toString('latin1', 0, 4)),
    async saved(page, { name, bytes }) {
      const root = await reopened(page, 'image', name, bytes)
      // black, as far as a lossy format keeps it
      await expect.poll(() => middle(root)).toBeLessThan(50)
    },
  },
  svg: {
    sample: () =>
      text(
        'drawing.svg',
        '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160"></svg>\n',
      ),
    async edit(page, root) {
      await root.getByRole('button', { name: 'Rectangle', exact: true }).click()
      const drawing = await measure(root.getByRole('img', { name: /artboard/ }))
      const at = (x: number, y: number) =>
        [drawing.x + drawing.width * x, drawing.y + drawing.height * y] as const
      await page.mouse.move(...at(0.3, 0.3))
      await page.mouse.down()
      await page.mouse.move(...at(0.7, 0.7), { steps: 8 })
      await page.mouse.up()
      // the selected shape loads its handles: the edit's code, no save's
      await expect(root.locator('.shape-handle[data-shape-handle="rect-size"]')).toBeVisible()
    },
    holds: (bytes) => textOf(bytes).includes('<rect'),
  },
  subtitles: {
    // each format's own file: Save As from another asks about what it loses
    sample(format) {
      const srt = '1\n00:00:01,000 --> 00:00:02,000\nAnn\n\n2\n00:00:02,000 --> 00:00:03,000\n'
      if (format === 'encoding') return inGbk('film.srt', `${srt}${chinese}`)
      const target = format === 'dfxp' ? 'ttml' : (format as 'srt')
      const { doc } = convertDocument(readDocument(`${srt}Ben\n`, 'srt'), target)
      return text(`film.${format}`, writeDocument(doc))
    },
    async edit(_page, root) {
      await root.locator('[data-su-cue]').first().click()
      await root.locator('[data-command="cue.text"]').fill(words)
      await expect(root.locator('[data-su-cue]').first()).toContainText(words)
    },
    holds: hasWords,
  },
  audio: {
    // its label brings the label strip with the opening
    sample(format) {
      // written only while the document is one such sound (sound-effects.md, .gladsound documents)
      if (format === 'gladsound') {
        const layers = [{ recipe: 'tone', params: { freq: 700 } }]
        return text('blip.gladsound', JSON.stringify({ format: 'gladsound', schema: 1, layers }))
      }
      const bytes = withWavLabels(writeWav([new Float32Array(88_200).fill(0.1)], 44_100), [
        { id: 'l1', at: 11_025, end: 11_025, text: 'Verse' },
      ])
      // an .opus is an Ogg file under another name
      return from('audio', { name: 'talk.wav', bytes }, format === 'opus' ? 'ogg' : format)
    },
    // the second half is deleted, which every format keeps, then a label is added
    async edit(page, root, format) {
      if (format === 'gladsound') {
        const pitch = root.locator('[data-command="layer.freq"]')
        await expect(pitch).toHaveValue('700')
        await pitch.fill('900')
        await pitch.press('Enter')
        return
      }
      await expect(root.locator('.au-labels')).toContainText('Verse')
      const wave = await measure(root.locator('canvas.au-wave'))
      await page.mouse.move(wave.x + wave.width * 0.5, wave.y + wave.height / 2)
      await page.mouse.down()
      await page.mouse.move(wave.x + wave.width - 1, wave.y + wave.height / 2, { steps: 5 })
      await page.mouse.up()
      await page.keyboard.press('Delete')
      await expect(root.getByRole('toolbar', { name: 'Playback' })).toContainText(/Length 0:01\.0/)
      await root.locator('[data-command="menu.edit"]').click()
      await root.locator('[data-command="toolbar.addLabel"]').click()
      await expect(root.locator('.au-label-field')).toBeFocused()
      await root.locator('.au-label-field').fill(words)
      await root.locator('.au-label-field').press('Enter')
    },
    holds: (bytes) => hasWords(bytes) || /"freq":\s*900\b/.test(textOf(bytes)),
    async saved(page, { name, bytes }) {
      const root = await reopened(page, 'audio', name, bytes)
      if (name.endsWith('.gladsound'))
        return expect(root.locator('[data-command="layer.freq"]')).toHaveValue('900')
      // an encoder may pad the end
      const length = root.getByRole('toolbar', { name: 'Playback' })
      await expect(length).toContainText(/Length 0:01\.[01]/)
    },
  },
}

/** the format whose test runs on every push, each written by Save */
const common: Record<string, string> = {
  docs: 'docx',
  sheets: 'xlsx',
  slides: 'pptx',
  design: 'glad',
  pdf: 'pdf',
  code: 'txt',
  music: 'gladmusic',
  image: 'png',
  svg: 'svg',
  audio: 'wav',
  subtitles: 'srt',
  scene3d: 'glb',
}

/** The tests of the formats `which` names, those of save-code.ts being shared out between them. */
export function offlineSaveTests(which: 'common' | 'others') {
  const net = new TestNetwork([{ root: testDist, origin: main, main: true }])
  test.skip(!built, 'needs a production build')
  test.use({ baseURL: main, viewport: { width: 1440, height: 900 } })
  test.setTimeout(240_000)
  test.beforeAll(async () => net.start())
  test.afterAll(async () => net.stop())
  test.beforeEach(async ({ page }) => {
    net.up()
    await fallbackFileApis(page)
  })

  /**
   * `sample` open in `kind`, edited with the line gone, its recovery copy there. Answers with a
   * list of the editor's files the copy and the saves after it run though no list of a save has
   * them: they may be there by chance, as what the editor likely needs next. One that ran before
   * the end of the edit is not seen.
   */
  async function editedOffline(page: Page, kind: SavingKind, format: string, sample: Sample) {
    const { edit, holds, copyName = (name: string) => name } = offlineSaves[kind]!
    await dropFile(page, sample.name, sample.bytes, '')
    const root = await editor(page, kind)
    if (kind === 'sheets')
      await expect(root.locator('#univer-container canvas').first()).toBeVisible()
    // the edit's own code with the save's; the writers of rarer formats come after ten idle seconds
    const idle = saveCode[kind].idle?.formats.includes(format)
    await lostOnceFetched(page, net, kind, [
      'likely',
      'save',
      ...(idle ? (['onUse'] as const) : []),
    ])
    await edit(page, root, format)
    const known = [
      ...listed('opening', kind),
      ...listed('save', kind),
      ...(idle ? listed('onUse', kind) : []),
    ]
    const strays = new Set<string>()
    // what the service worker answers is seen too; the idle preload's own requests are no scripts
    page.on('request', (request) => {
      const file = request.url().slice(main.length + 1)
      if (request.resourceType() !== 'script' || !listed('editors', kind).includes(file)) return
      if (!known.includes(file) && !ofTheShell.test(file)) strays.add(file)
    })
    const kept = async () => {
      const copy = await recoveryBytes(page, copyName(sample.name))
      return !!copy && holds(copy)
    }
    await expect.poll(kept, { timeout: 60_000 }).toBe(true)
    return strays
  }
  const inKind = async (page: Page, kind: SavingKind) => {
    test.skip(!listed('editors', kind).length, `${kind} is not in this build`)
    const chosen = openWithChoices.filter(({ editors }) => editors.includes(kind))
    await page.addInitScript(
      ({ kind, ids }) => {
        for (const id of ids) localStorage.setItem(`gladoffice.shell.openWith:${id}`, kind)
      },
      { kind, ids: chosen.map(({ id }) => id) },
    )
    await controlledShell(page)
  }

  for (const kind of Object.keys(saveCode) as SavingKind[]) {
    const { formats, online } = saveCode[kind]
    const rest = formats.filter((format) => format !== 'recovery' && format !== common[kind])
    // Code's writer is one for every extension that is no Save As type
    const plain = kind === 'code' ? rest.filter((f) => f !== 'encoding' && !converted(f)) : []
    const own = which === 'common' ? [common[kind]!] : rest.filter((f) => !plain.includes(f))

    for (const format of own)
      test(`${kind}: the first edit after the line is gone has a recovery copy and saves as ${format}`, async ({
        page,
      }, testInfo) => {
        await inKind(page, kind)
        const sample = await offlineSaves[kind]!.sample(format)
        const strays = await editedOffline(page, kind, format, sample)
        const ending = format === 'encoding' ? sample.name.split('.').pop() : format
        const written: Uint8Array[] = []
        // Save is only of the document's own format; Save As loads more, as a card of options
        if (!sample.saveAs)
          written.push(readFileSync(await (await orRefused(page, strays, save(page))).path()))
        if (kind === 'image' && format === 'webp' && !(await browserWritesWebp(page))) {
          await fileMenuItem(page, /^Save As…/)
          const formats = await menuEntries(page.locator('#save-format-dialog'))
          expect(formats.map(({ value }) => value)).not.toContain('webp')
        } else if (format !== 'encoding')
          written.push(
            (
              await orRefused(
                page,
                strays,
                saveDownload(page, testInfo, `download.${ending}`, sample.saveAs),
              )
            ).bytes,
          )
        await expect(notices(page)).toHaveCount(0)
        expect([...strays], 'a save runs these, and no list of a save has them').toEqual([])
        const { holds, saved } = offlineSaves[kind]!
        if (saved) net.up()
        for (const [at, bytes] of written.entries()) {
          if (format === 'encoding') expect(decodeTextAs(bytes, 'gb18030').text).toContain('东京')
          if (saved) await saved(page, { name: `saved-${at}.${ending}`, bytes })
          else expect(await holds(bytes)).toBe(true)
        }
      })

    if (which === 'others' && plain.length)
      test(`${kind}: a text file of every other extension saves with the line gone`, async ({
        page,
      }) => {
        test.setTimeout(900_000)
        await inKind(page, kind)
        for (const format of plain) {
          net.up()
          const sample = await offlineSaves[kind]!.sample(format)
          await editedOffline(page, kind, format, sample)
          expect(hasWords(readFileSync(await (await save(page)).path())), format).toBe(true)
          await closeActive(page)
        }
      })

    for (const format of which === 'others' ? Object.keys(online ?? {}) : [])
      test(`${kind}: a save as ${format} with the line gone is refused and the document kept`, async ({
        page,
        request,
      }) => {
        // Audio's is M4A, with an encoder of its own
        const converts = kind === 'audio' || !!(await converterManifest(request))
        test.skip(!converts, 'built without GLADOFFICE_CONVERT_DIR')
        await inKind(page, kind)
        const sample = await offlineSaves[kind]!.sample(common[kind]!)
        const { saveAs: _own, ...base } = sample
        await editedOffline(page, kind, format, base)
        await fileMenuItem(page, /^Save As…/)
        const chooser = page.locator('#save-format-dialog')
        await pickMenu(chooser, format)
        await chooser.getByRole('button', { name: 'Save', exact: true }).click()
        await refusedAndKept(page, notices(page), base.name)
      })
  }

  for (const format of which === 'others' ? ['csv', 'json'] : [])
    test(`sheets: the question before a workbook is saved as ${format} comes with the line gone`, async ({
      page,
    }, testInfo) => {
      await inKind(page, 'sheets')
      const workbook = await offlineSaves.sheets!.sample('xlsx')
      const strays = await editedOffline(page, 'sheets', format, workbook)
      const name = format.toUpperCase()
      const root = await editor(page, 'sheets')
      // a formula is lost in both, and the save waits for its result
      await root.locator('#univer-container [contenteditable="true"]').first().focus()
      await page.keyboard.type('=1+2')
      await page.keyboard.press('Enter')
      const keep = root
        .getByRole('dialog', { name: `Save as ${name}?` })
        .getByRole('button', { name: `Save as ${name}`, exact: true })
      const [{ bytes }] = await Promise.all([
        orRefused(page, strays, saveDownload(page, testInfo, `download.${format}`, format)),
        keep.click(),
      ])
      expect([...strays]).toEqual([])
      expect(hasWords(bytes)).toBe(true)
    })

  async function refusedAndKept(page: Page, reason: Locator, name: string) {
    await expect(reason.first()).toBeVisible({ timeout: 60_000 })
    await expect(activeTab(page)).toHaveClass(/is-dirty/)
    expect(hasWords((await recoveryBytes(page, name))!)).toBe(true)
  }

  if (which === 'common')
    test('an export whose code is not there is refused with the reason and keeps the document', async ({
      page,
    }) => {
      await inKind(page, 'docs')
      const sample = await offlineSaves.docs!.sample('docx')
      await editedOffline(page, 'docs', 'docx', sample)
      await fileMenuItem(page, /^EPUB/, /^Export$/)
      const status = (await editor(page, 'docs')).getByText(/EPUB export failed/)
      await refusedAndKept(page, status, sample.name)
      expect(hasWords(readFileSync(await (await save(page)).path()))).toBe(true)
    })
}
