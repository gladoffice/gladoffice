// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Batch convert page (docs/spec/conversions.md, 10.2 and 10.5; shell.md, Batch convert page).
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, expect, it, vi, type Mock } from 'vitest'
import type { OfficeFile } from '@gladoffice/platform'
import { flushSync, mount, unmount } from 'svelte'
import { fireEvent, within } from '@testing-library/dom'

vi.mock('../../src/lib/workspace.svelte', () => ({
  activate: vi.fn(),
  exportFromEditor: vi.fn(async () => true),
}))
vi.mock('@gladoffice/platform/yield-to-main', () => ({ nextPaint: async () => {} }))

import ConvertPage from '../../src/components/ConvertPage.svelte'
import type { ConvertEngine } from '../../src/convert-engine'
import { tablePairs } from '../../src/convert-map'
import { setLanguage } from '../../src/i18n/runtime.svelte'
import { handFiles } from '../../src/lib/handed-files'
import { ui } from '../../src/lib/ui.svelte'
import { shortcuts } from '../../src/tools/shortcuts'

let component: ReturnType<typeof mount> | undefined
let engine: ConvertEngine
let exportFile: Mock<(file: OfficeFile) => Promise<boolean>>
beforeEach(() => {
  ui.page = 'convert'
  exportFile = vi.fn(async () => true)
  engine = {
    convertFiles: vi.fn<ConvertEngine['convertFiles']>(async (jobs, { progress }) => {
      for (const [index, job] of jobs.entries()) progress?.(index + 1, jobs.length, job.file.name)
      return {
        files: jobs.map((job) => ({
          name: job.file.name.replace(/\.\w+$/, `.${job.choice!.target.ext}`),
          bytes: new Uint8Array([1]),
          mimeType: 'application/octet-stream',
        })),
        skipped: [],
        notes: [],
        canceled: false,
      }
    }),
    convertedOutput: vi.fn<ConvertEngine['convertedOutput']>(async (files) =>
      files[0] ? { id: 'out', lastModified: 0, ...files[0] } : null,
    ),
  }
})
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  await setLanguage('en')
})

function show(query = ''): HTMLElement {
  const target = document.createElement('div')
  document.body.append(target)
  component = mount(ConvertPage, {
    target,
    props: { query, engine: async () => engine, exportFile },
  })
  flushSync()
  return target
}

async function add(target: HTMLElement, ...names: string[]): Promise<void> {
  const input = target.querySelector<HTMLInputElement>('[data-convert-input]')!
  const before = target.querySelectorAll('[data-convert-files] li').length
  const files = names.map((name) => new File([new Uint8Array([0])], name))
  Object.defineProperty(input, 'files', { configurable: true, value: files })
  fireEvent.change(input)
  await vi.waitFor(() =>
    expect(target.querySelectorAll('[data-convert-files] li')).toHaveLength(before + names.length),
  )
  flushSync()
}

const rows = (target: HTMLElement) =>
  [...target.querySelectorAll<HTMLElement>('[data-convert-files] li')].map((row) =>
    [...row.querySelectorAll('span')].map((span) => span.textContent!.trim()),
  )
/** a shared Select's rows, by its trigger (`value` on the trigger is the chosen value) */
const selectRows = (trigger: HTMLElement) => {
  if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger)
  flushSync()
  return [...trigger.closest('.menu-select')!.querySelectorAll<HTMLElement>('[role="option"]')]
}
/** a Select's values, in order; leaves the list closed */
const values = (trigger: HTMLElement) => {
  const entries = selectRows(trigger).map((row) => row.dataset.value)
  fireEvent.click(trigger)
  flushSync()
  return entries
}
/** picks a value in a Select as the user does: open the list, click the row */
const pick = (trigger: HTMLElement, value: string) => {
  selectRows(trigger)
    .find((row) => row.dataset.value === value)!
    .click()
  flushSync()
}
/** a format menu (the shared MenuSelect): its chosen value, its entries and a pick */
const formatMenu = (menu: HTMLElement) => {
  const open = () => {
    fireEvent.click(menu.querySelector('button[aria-haspopup]')!)
    flushSync()
    return [...menu.querySelectorAll<HTMLElement>('[role="option"]')]
  }
  const close = () => {
    if (menu.querySelector('[role="listbox"]')) open()
  }
  return {
    get value() {
      return menu.dataset.value
    },
    get label() {
      return menu.querySelector('button[aria-haspopup]')!.textContent!.trim()
    },
    values() {
      const entries = open().map((option) => option.dataset.value)
      close()
      return entries
    },
    pick(ext: string) {
      fireEvent.click(open().find((option) => option.dataset.value === ext)!)
      flushSync()
    },
  }
}

it('one format for all marks the files that cannot be written in it', async () => {
  const target = show('to=pdf')
  await add(target, 'report.docx', 'song.mp3', 'blob.bin')
  // the route chose One format for all, PDF
  expect(target.querySelector<HTMLInputElement>('[data-convert-mode="all"]')!.checked).toBe(true)
  expect(target.querySelector<HTMLElement>('[data-convert-all-target]')!.dataset.value).toBe('pdf')
  expect(rows(target)).toEqual([
    ['report.docx', 'Document', 'PDF Document (.pdf)'],
    ['song.mp3', 'Audio', 'Cannot be converted to PDF Document (.pdf)'],
    ['blob.bin', '', 'Cannot be converted'],
  ])
  // the run converts only the file that can be written, and lists the others with their reasons
  fireEvent.click(target.querySelector('[data-convert-run]')!)
  await vi.waitFor(() => expect(exportFile).toHaveBeenCalledTimes(1))
  const [jobs] = vi.mocked(engine.convertFiles).mock.calls[0]!
  expect(jobs.map((job) => [job.file.name, job.choice!.kind, job.choice!.target.ext])).toEqual([
    ['report.docx', 'docs', 'pdf'],
  ])
  expect(exportFile.mock.calls[0]![0]).toMatchObject({ name: 'report.pdf' })
  flushSync()
  const skipped = target.querySelector<HTMLElement>('[data-convert-skipped]')!
  expect(skipped.textContent).toContain('song.mp3')
  expect(skipped.textContent).toContain('Cannot be converted to PDF Document (.pdf)')
  expect(skipped.textContent).toContain('blob.bin')
})

it("the run's notes show once each under Notes, with a count when repeated", async () => {
  const target = show('to=pdf')
  await add(target, 'a.docx', 'b.docx')
  expect(target.querySelector('[data-convert-notes]')).toBeNull()
  vi.mocked(engine.convertFiles).mockResolvedValueOnce({
    files: [{ name: 'a.pdf', bytes: new Uint8Array([1]), mimeType: 'application/pdf' }],
    skipped: [],
    notes: [
      { text: 'Some fonts could not be downloaded', count: 2 },
      { text: 'an alert', count: 1 },
    ],
    canceled: false,
  })
  fireEvent.click(target.querySelector('[data-convert-run]')!)
  await vi.waitFor(() => expect(exportFile).toHaveBeenCalledTimes(1))
  flushSync()
  const notes = target.querySelector<HTMLElement>('[data-convert-notes]')!
  expect(notes.querySelector('h2')!.textContent).toBe('Notes')
  expect(
    [...notes.querySelectorAll('li')].map((li) =>
      [...li.querySelectorAll('span')].map((span) => span.textContent),
    ),
  ).toEqual([['Some fonts could not be downloaded', '×2'], ['an alert']])
})

it('a format per type offers only each category’s real targets', async () => {
  const target = show()
  await add(target, 'report.docx', 'photo.png', 'song.mp3')
  // two or more categories: a format per type, one menu per category present
  expect(target.querySelector<HTMLInputElement>('[data-convert-mode="per-type"]')!.checked).toBe(
    true,
  )
  const menu = (category: string) =>
    formatMenu(target.querySelector<HTMLElement>(`[data-convert-target="${category}"]`)!)
  expect(target.querySelectorAll('[data-convert-target]')).toHaveLength(3)
  // the project file last (conversions.md, the Audio, video row)
  expect(menu('audio').values()).toEqual(['wav', 'flac', 'mp3', 'm4a', 'ogg', 'gladaudio'])
  expect(menu('images').values()).toContain('webp')
  expect(menu('images').values()).not.toContain('docx')
  expect(menu('docs').values()).toContain('pdf')
  expect(menu('docs').values()).not.toContain('mp3')
  // each starts at its first target that is not the files' own format
  expect(menu('audio').value).toBe('wav')
  expect(menu('images').value).not.toBe('png')
  expect(menu('docs').value).not.toBe('docx')
  // the label names the type as Save As does
  expect(menu('audio').label).toBe('WAV Audio, 16-bit (.wav)')
  // the chosen targets go to the runner
  menu('images').pick('webp')
  fireEvent.click(target.querySelector('[data-convert-run]')!)
  await vi.waitFor(() => expect(engine.convertFiles).toHaveBeenCalled())
  const [jobs] = vi.mocked(engine.convertFiles).mock.calls[0]!
  expect(jobs.map((job) => job.choice!.target.ext)).toEqual([menu('docs').value, 'webp', 'wav'])
})

it('options show only for chosen targets that have them', async () => {
  const target = show()
  await add(target, 'report.docx', 'photo.png', 'song.wav')
  const choose = (category: string, ext: string) =>
    formatMenu(target.querySelector<HTMLElement>(`[data-convert-target="${category}"]`)!).pick(ext)
  const has = (selector: string) => target.querySelector(selector) !== null
  choose('docs', 'pdf')
  choose('audio', 'flac')
  choose('images', 'png')
  // PNG has no quality, but Resize; no bitrate for FLAC, no page for a Docs PDF
  expect(has('[data-convert-quality]')).toBe(false)
  expect(has('[data-convert-resize]')).toBe(true)
  expect(has('[data-convert-bitrate]')).toBe(false)
  expect(has('[data-convert-page-size]')).toBe(false)
  // WebP: the Image editor's start quality
  choose('images', 'webp')
  expect(target.querySelector<HTMLInputElement>('[data-convert-quality]')!.value).toBe('90')
  // MP3: Audio's bitrates and default
  choose('audio', 'mp3')
  const bitrate = target.querySelector<HTMLButtonElement>('[data-convert-bitrate]')!
  expect(values(bitrate)).toEqual(['96', '128', '160', '192', '256', '320'])
  expect(bitrate.value).toBe('192')
  // pictures to PDF: page size, and a margin on A4 and Letter only
  choose('images', 'pdf')
  expect(has('[data-convert-quality]')).toBe(false)
  expect(has('[data-convert-resize]')).toBe(false)
  const page = target.querySelector<HTMLButtonElement>('[data-convert-page-size]')!
  expect(page.value).toBe('fit')
  expect(has('[data-convert-margin]')).toBe(false)
  pick(page, 'a4')
  expect(target.querySelector<HTMLInputElement>('[data-convert-margin]')!.value).toBe('10')
  // the run takes them
  fireEvent.click(target.querySelector('[data-convert-run]')!)
  await vi.waitFor(() => expect(engine.convertFiles).toHaveBeenCalled())
  expect(vi.mocked(engine.convertFiles).mock.calls[0]![1].settings).toEqual({
    pdf: { pageSize: 'a4', margin: 10 },
    bitrate: 192,
    // the Docs PDF's Bookmarks from headings, on (conversions.md 10.7, `pdf` (Docs))
    export: { pdf: { bookmarks: true } },
  })
})

it("the route's to and from preselect the target and the accepted types", async () => {
  let target = show('to=.PDF&from=docx,.MD,nope')
  const input = () => target.querySelector<HTMLInputElement>('[data-convert-input]')!
  expect(input().accept).toBe('.docx,.md')
  expect(target.querySelector<HTMLInputElement>('[data-convert-mode="all"]')!.checked).toBe(true)
  expect(target.querySelector<HTMLElement>('[data-convert-all-target]')!.dataset.value).toBe('pdf')
  await unmount(component!)
  target.remove()
  // unknown values are ignored: no preselection, every opened type accepted
  target = show('to=nope&from=nope')
  expect(target.querySelector('[data-convert-all-target]')).toBeNull()
  expect(input().accept.split(',')).toEqual(expect.arrayContaining(['.docx', '.png', '.mp3']))
})

it('a target is named for the asked types before a file is there', () => {
  show('to=webp&from=jpg,png')
  const target = document.querySelector('[data-convert-all-target]')!
  expect(target.textContent).toContain('WebP Image')
})

it('Compress pictures says so and shows quality and size before a file is there', async () => {
  const href = shortcuts.find(({ id }) => id === 'compress-pictures')!
  const target = show('href' in href ? href.href.split('?')[1] : '')
  const note = () => within(target).queryByText(/^Makes pictures smaller/)
  const quality = () => target.querySelector<HTMLInputElement>('[data-convert-quality]')
  expect(note()).not.toBeNull()
  expect(quality()!.value).toBe('80')
  expect(target.querySelector('[data-convert-resize]')).not.toBeNull()
  // what was set before the files stays with them
  setValue(target, '[data-convert-quality]', '60')
  await add(target, 'photo.jpg')
  expect(await runSettings(target)).toMatchObject({ quality: 60, resize: { mode: 'none' } })
  // a format without a quality compresses nothing
  chooseAll(target, 'png')
  expect(quality()).toBeNull()
  expect(note()).toBeNull()
})

it('a link without a quality says nothing of compressing and shows no options yet', () => {
  const target = show('to=webp&from=jpg')
  expect(within(target).queryByText(/^Makes pictures smaller/)).toBeNull()
  expect(target.querySelector('[data-convert-quality]')).toBeNull()
})

it('the page shows progress at once, and Cancel exports nothing', async () => {
  let release: () => void = () => {}
  engine.convertFiles = vi.fn<ConvertEngine['convertFiles']>(
    (_jobs, { signal }) =>
      new Promise((resolve) => {
        release = () => resolve({ files: [], skipped: [], notes: [], canceled: !!signal?.aborted })
      }),
  )
  const target = show('to=pdf')
  await add(target, 'a.docx', 'b.docx')
  fireEvent.click(target.querySelector('[data-convert-run]')!)
  await vi.waitFor(() =>
    expect(target.querySelector('[data-convert-progress]')?.textContent?.trim()).toBe(
      '1 of 2: a.docx',
    ),
  )
  fireEvent.click(target.querySelector('[data-convert-cancel]')!)
  release()
  await vi.waitFor(() => expect(target.querySelector('[data-convert-cancel]')).toBeNull())
  expect(target.textContent).toContain('Canceled: nothing was exported.')
  expect(exportFile).not.toHaveBeenCalled()
})

it('Cancel while the zip is prepared exports nothing and shows no notes', async () => {
  vi.mocked(engine.convertFiles).mockResolvedValueOnce({
    files: [
      { name: 'a.pdf', bytes: new Uint8Array([1]), mimeType: 'application/pdf' },
      { name: 'b.pdf', bytes: new Uint8Array([1]), mimeType: 'application/pdf' },
    ],
    skipped: [],
    notes: [{ text: 'an alert', count: 2 }],
    canceled: false,
  })
  // the zip module still loading when Cancel is pressed
  let release: () => void = () => {}
  engine.convertedOutput = vi.fn<ConvertEngine['convertedOutput']>(
    () =>
      new Promise((resolve) => {
        release = () =>
          resolve({
            id: 'out',
            lastModified: 0,
            name: 'converted.zip',
            bytes: new Uint8Array([1]),
            mimeType: 'application/zip',
          })
      }),
  )
  const target = show('to=pdf')
  await add(target, 'a.docx', 'b.docx')
  fireEvent.click(target.querySelector('[data-convert-run]')!)
  await vi.waitFor(() => expect(engine.convertedOutput).toHaveBeenCalled())
  fireEvent.click(target.querySelector('[data-convert-cancel]')!)
  release()
  await vi.waitFor(() => expect(target.querySelector('[data-convert-cancel]')).toBeNull())
  expect(target.textContent).toContain('Canceled: nothing was exported.')
  expect(target.querySelector('[data-convert-notes]')).toBeNull()
  expect(exportFile).not.toHaveBeenCalled()
})

it('Settings is collapsed and shows only for targets with options', async () => {
  const target = show()
  await add(target, 'report.docx', 'deck.pptx')
  const choose = (category: string, ext: string) =>
    formatMenu(target.querySelector<HTMLElement>(`[data-convert-target="${category}"]`)!).pick(ext)
  const settings = () => target.querySelector<HTMLDetailsElement>('[data-convert-settings]')
  const groups = () =>
    [...target.querySelectorAll<HTMLElement>('[data-convert-group]')].map(
      (group) => group.dataset.convertGroup,
    )
  // an ODT and a Slides PDF have no options: no Settings
  choose('docs', 'odt')
  choose('slides', 'pdf')
  expect(settings()).toBeNull()
  // a Docs PDF takes its Bookmarks group (conversions.md 10.7, `pdf` (Docs)), collapsed
  choose('docs', 'pdf')
  expect(settings()!.open).toBe(false)
  expect(groups()).toEqual(['pdf'])
  // a Docs EPUB takes the EPUB group, collapsed
  choose('docs', 'epub')
  expect(settings()!.open).toBe(false)
  expect(within(settings()!).getByText('Settings').tagName).toBe('SUMMARY')
  expect(groups()).toEqual(['epub'])
  // a Slides video adds its group, in the groups' own order
  choose('slides', 'mp4')
  expect(groups()).toEqual(['video', 'epub'])
  expect(settings()!.open).toBe(false)
  choose('docs', 'pdf')
  choose('slides', 'jpg')
  expect(groups()).toEqual(['images', 'pdf'])
})

it("Settings starts at each group's defaults and passes the chosen values to the run", async () => {
  const target = show()
  await add(target, 'report.docx', 'deck.pptx', 'scan.pdf')
  const choose = (category: string, ext: string) =>
    formatMenu(target.querySelector<HTMLElement>(`[data-convert-target="${category}"]`)!).pick(ext)
  choose('docs', 'epub')
  choose('slides', 'gif')
  choose('pdf', 'jpg')
  const settings = target.querySelector<HTMLDetailsElement>('[data-convert-settings]')!
  settings.open = true
  flushSync()
  const field = <T extends HTMLElement>(name: string) =>
    target.querySelector<T>(`[data-convert-setting="${name}"]`)!
  // each prefilled with its start value (EXPORT_OPTIONS)
  expect(values(field<HTMLButtonElement>('gif.width'))).toEqual(['360', '480', '720'])
  expect(field<HTMLButtonElement>('gif.width').value).toBe('720')
  expect(field<HTMLButtonElement>('gif.fps').value).toBe('15')
  expect(field<HTMLInputElement>('images.quality').value).toBe('92')
  expect(field<HTMLButtonElement>('images.scale').value).toBe('2')
  expect(field<HTMLInputElement>('epub.toc').checked).toBe(true)
  expect(target.querySelector('[data-convert-setting^="video."]')).toBeNull()
  // changed values go to the run
  pick(field<HTMLButtonElement>('gif.width'), '360')
  const quality = field<HTMLInputElement>('images.quality')
  quality.value = '70'
  fireEvent.input(quality)
  fireEvent.click(field<HTMLInputElement>('epub.toc'))
  flushSync()
  fireEvent.click(target.querySelector('[data-convert-run]')!)
  await vi.waitFor(() => expect(engine.convertFiles).toHaveBeenCalled())
  expect(vi.mocked(engine.convertFiles).mock.calls[0]![1].settings).toEqual({
    export: {
      gif: { width: 360, fps: 15, perPage: 5 },
      images: { quality: 70, scale: 2 },
      epub: { toc: false },
    },
  })
  // a video starts at 1080p, 30 fps and high quality
  choose('slides', 'mp4')
  expect(field<HTMLButtonElement>('video.resolution').value).toBe('1080')
  expect(field<HTMLButtonElement>('video.fps').value).toBe('30')
  expect(field<HTMLButtonElement>('video.videoQuality').value).toBe('high')
})

// the formats map (10.8)
async function openMap(target: HTMLElement): Promise<HTMLElement> {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query }))
  const details = target.querySelector<HTMLDetailsElement>('[data-convert-map]')!
  details.open = true
  details.dispatchEvent(new Event('toggle'))
  // the map's chunk is imported on first open: under a full parallel run that takes more
  // than waitFor's default second
  await vi.waitFor(
    () => {
      flushSync()
      expect(details.querySelector('.cmap')).not.toBeNull()
    },
    { timeout: 10_000 },
  )
  return details
}
const chip = (map: HTMLElement, ext: string) =>
  map.querySelector<HTMLButtonElement>(`.cmap-node[data-ext="${ext}"] button`)!

it('the formats map is collapsed and loads only when opened', async () => {
  const target = show()
  const details = target.querySelector<HTMLDetailsElement>('[data-convert-map]')!
  expect(details.open).toBe(false)
  expect(details.querySelector('summary')!.textContent).toBe('Which formats are supported?')
  expect(details.querySelector('.cmap')).toBeNull()
  const map = await openMap(target)
  // the common categories show, the rest are behind More categories
  const more = map.querySelector<HTMLDetailsElement>('[data-convert-map-more]')!
  expect(more.open).toBe(false)
  expect(chip(map, 'docx').closest('[data-convert-map-more]')).toBeNull()
  expect(chip(map, 'mp3').closest('[data-convert-map-more]')).toBe(more)
  fireEvent.click(chip(map, 'docx'))
  flushSync()
  expect(chip(map, 'docx').getAttribute('aria-pressed')).toBe('true')
  expect(map.querySelector('.cmap-node[data-ext="pdf"]')!.classList.contains('is-to')).toBe(true)
  expect(map.querySelector('[role="status"]')!.textContent).toMatch(/^DOCX converts to: .*PDF/)
  fireEvent.keyDown(window, { key: 'Escape' })
  flushSync()
  expect(map.querySelectorAll('.is-src, .is-to')).toHaveLength(0)
  vi.unstubAllGlobals()
})

it("clicking a highlighted target sets the converter's target in either mode", async () => {
  const target = show()
  await add(target, 'a.docx', 'b.png')
  const map = await openMap(target)
  // only the listed files' formats and their targets
  expect(map.querySelector('.cmap-node[data-ext="mp3"]')).toBeNull()
  fireEvent.click(chip(map, 'docx'))
  flushSync()
  fireEvent.click(chip(map, 'odt'))
  flushSync()
  expect(target.querySelector<HTMLElement>('[data-convert-target="docs"]')!.dataset.value).toBe(
    'odt',
  )
  fireEvent.click(target.querySelector('[data-convert-mode="all"]')!)
  flushSync()
  fireEvent.click(chip(map, 'png'))
  flushSync()
  fireEvent.click(chip(map, 'webp'))
  flushSync()
  expect(target.querySelector<HTMLElement>('[data-convert-all-target]')!.dataset.value).toBe('webp')
  vi.unstubAllGlobals()
})

it('with no files listed, a highlighted target is chosen like any other format', async () => {
  const target = show()
  const map = await openMap(target)
  const status = map.querySelector('[role="status"]')!
  fireEvent.click(chip(map, 'docx'))
  flushSync()
  const pdf = chip(map, 'pdf')
  expect(pdf.closest('.cmap-node')!.classList.contains('is-to')).toBe(true)
  expect(pdf.disabled).toBe(false)
  // a click (or Enter, which clicks a button) chooses it: its own targets light up
  fireEvent.click(pdf)
  flushSync()
  expect(pdf.getAttribute('aria-pressed')).toBe('true')
  expect(chip(map, 'docx').getAttribute('aria-pressed')).toBe('false')
  expect(status.textContent).toMatch(/^PDF converts to: /)
  // a target in the folded categories is chosen too, and stays in view
  const more = map.querySelector<HTMLDetailsElement>('[data-convert-map-more]')!
  fireEvent.click(chip(map, 'docx'))
  flushSync()
  fireEvent.click(chip(map, 'epub'))
  flushSync()
  expect(chip(map, 'epub').getAttribute('aria-pressed')).toBe('true')
  expect(more.open).toBe(true)
  // a target that converts to nothing itself stays clickable while chosen, and clicking it
  // again clears
  const zipFrom = tablePairs().find((pair) => pair.to === 'zip')!.from
  fireEvent.click(chip(map, 'docx'))
  flushSync()
  fireEvent.click(chip(map, zipFrom))
  flushSync()
  fireEvent.click(chip(map, 'zip'))
  flushSync()
  expect(chip(map, 'zip').getAttribute('aria-pressed')).toBe('true')
  expect(chip(map, 'zip').disabled).toBe(false)
  fireEvent.click(chip(map, 'zip'))
  flushSync()
  expect(map.querySelectorAll('.is-src, .is-to')).toHaveLength(0)
  vi.unstubAllGlobals()
})

it('choosing a format opens the folded categories that hold its targets until reset', async () => {
  const target = show()
  const map = await openMap(target)
  const more = map.querySelector<HTMLDetailsElement>('[data-convert-map-more]')!
  // DOCX converts to EPUB, an e-book behind More categories
  fireEvent.click(chip(map, 'docx'))
  flushSync()
  expect(more.open).toBe(true)
  expect(map.querySelector('.cmap-node[data-ext="epub"]')!.classList.contains('is-to')).toBe(true)
  fireEvent.keyDown(window, { key: 'Escape' })
  flushSync()
  expect(more.open).toBe(false)
  // opened by hand, it stays open after a reset
  more.open = true
  fireEvent.click(chip(map, 'docx'))
  flushSync()
  fireEvent.click(map.querySelector('.cmap-box h3')!)
  flushSync()
  expect(map.querySelectorAll('.is-src')).toHaveLength(0)
  expect(more.open).toBe(true)
  vi.unstubAllGlobals()
})

/** choose a target for one category of the listed files */
function chooser(target: HTMLElement) {
  return (category: string, ext: string) =>
    formatMenu(target.querySelector<HTMLElement>(`[data-convert-target="${category}"]`)!).pick(ext)
}
/** choose the one format for all */
const chooseAll = (target: HTMLElement, ext: string) =>
  formatMenu(target.querySelector<HTMLElement>('[data-convert-all-target]')!).pick(ext)
/** types into an input, or picks in a Select (its trigger is a combobox) */
function setValue(target: HTMLElement, selector: string, value: string, type = 'input'): void {
  const field = target.querySelector<HTMLInputElement>(selector)!
  if (field.getAttribute('role') === 'combobox') return pick(field, value)
  field.value = value
  fireEvent[type === 'change' ? 'change' : 'input'](field)
  flushSync()
}
async function runSettings(target: HTMLElement) {
  fireEvent.click(target.querySelector('[data-convert-run]')!)
  await vi.waitFor(() => expect(engine.convertFiles).toHaveBeenCalled())
  return vi.mocked(engine.convertFiles).mock.calls.at(-1)![1].settings
}

it('a changed picture quality and a resize by percent reach the run', async () => {
  const target = show()
  await add(target, 'photo.png', 'song.wav')
  const choose = chooser(target)
  choose('images', 'webp')
  choose('audio', 'mp3')
  setValue(target, '[data-convert-quality]', '70')
  setValue(target, '[data-convert-resize]', 'percent', 'change')
  setValue(target, '[data-convert-percent]', '25')
  // and a changed MP3 bitrate
  setValue(target, '[data-convert-bitrate]', '320', 'change')
  expect(await runSettings(target)).toEqual({
    quality: 70,
    resize: { mode: 'percent', percent: 25 },
    bitrate: 320,
  })
})

it('a resize to fit a width and height reaches the run, kept inside its limits', async () => {
  const target = show()
  await add(target, 'photo.png')
  chooseAll(target, 'jpg')
  setValue(target, '[data-convert-resize]', 'fit', 'change')
  expect(target.querySelector('[data-convert-percent]')).toBeNull()
  setValue(target, '[data-convert-width]', '800')
  setValue(target, '[data-convert-height]', '99999')
  const settings = await runSettings(target)
  expect(settings).toMatchObject({ resize: { mode: 'fit', width: 800, height: 16384 } })
})

it('changed video settings reach the run', async () => {
  const target = show()
  await add(target, 'deck.pptx')
  chooseAll(target, 'mp4')
  target.querySelector<HTMLDetailsElement>('[data-convert-settings]')!.open = true
  flushSync()
  const setting = (name: string, value: string) =>
    setValue(target, `[data-convert-setting="${name}"]`, value, 'change')
  setting('video.resolution', '720')
  setting('video.fps', '60')
  setting('video.videoQuality', 'very-high')
  expect(await runSettings(target)).toMatchObject({
    export: { video: { resolution: 720, fps: 60, videoQuality: 'very-high' } },
  })
})

it('turning off PDF bookmarks reaches the conversion run', async () => {
  const target = show('to=pdf')
  await add(target, 'report.docx')
  target.querySelector<HTMLDetailsElement>('[data-convert-settings]')!.open = true
  flushSync()
  const bookmarks = within(target).getByRole('checkbox', {
    name: 'Bookmarks from headings',
  })
  expect(bookmarks).toHaveProperty('checked', true)
  fireEvent.click(bookmarks)
  expect(await runSettings(target)).toMatchObject({ export: { pdf: { bookmarks: false } } })
  await vi.waitFor(() =>
    expect(exportFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'report.pdf' })),
  )
})

it('a changed GIF frame rate and page-image scale reach the run', async () => {
  const target = show()
  await add(target, 'deck.pptx', 'scan.pdf')
  const choose = chooser(target)
  choose('slides', 'gif')
  choose('pdf', 'jpg')
  target.querySelector<HTMLDetailsElement>('[data-convert-settings]')!.open = true
  flushSync()
  const setting = (name: string, value: string) =>
    setValue(target, `[data-convert-setting="${name}"]`, value, 'change')
  setting('gif.fps', '10')
  setting('images.scale', '3')
  expect(await runSettings(target)).toMatchObject({
    export: { gif: { fps: 10 }, images: { scale: 3 } },
  })
})

it('removing a listed file leaves it out of the run', async () => {
  const target = show()
  await add(target, 'a.docx', 'b.docx')
  chooseAll(target, 'pdf')
  fireEvent.click(within(target).getByRole('button', { name: 'Remove a.docx' }))
  flushSync()
  expect(rows(target).map((row) => row[0])).toEqual(['b.docx'])
  fireEvent.click(target.querySelector('[data-convert-run]')!)
  await vi.waitFor(() => expect(engine.convertFiles).toHaveBeenCalled())
  const jobs = vi.mocked(engine.convertFiles).mock.calls[0]![0]
  expect(jobs.map((job) => job.file.name)).toEqual(['b.docx'])
})

it('files dropped on the page join the list', async () => {
  const target = show()
  const panel = target.querySelector<HTMLElement>('.convert-page')!
  const files = [new File([new Uint8Array([0])], 'dropped.docx')]
  const dataTransfer = { types: ['Files'], files, dropEffect: 'none' }
  const over = new Event('dragover', { bubbles: true, cancelable: true })
  Object.defineProperty(over, 'dataTransfer', { value: dataTransfer })
  panel.dispatchEvent(over)
  expect(over.defaultPrevented).toBe(true)
  const drop = new Event('drop', { bubbles: true, cancelable: true })
  Object.defineProperty(drop, 'dataTransfer', { value: dataTransfer })
  panel.dispatchEvent(drop)
  expect(drop.defaultPrevented).toBe(true)
  await vi.waitFor(() => expect(rows(target).map((row) => row[0])).toEqual(['dropped.docx']))
})

it('the page starts with the files dropped on the Tools page, once', async () => {
  handFiles([new File([new Uint8Array([0])], 'dropped.docx')])
  const target = show()
  await vi.waitFor(() => expect(rows(target).map((row) => row[0])).toEqual(['dropped.docx']))
  await unmount(component!)
  expect(rows(show())).toEqual([])
})

it('the way back leads to Tools', () => {
  const target = show()
  const back = within(target).getByRole('link', { name: 'Tools' })
  expect(back.getAttribute('href')).toBe('#/tools')
})

it('the mode switch turns one format for all into a format per type and back', async () => {
  const target = show()
  await add(target, 'report.docx', 'photo.png')
  const mode = (name: string) =>
    target.querySelector<HTMLInputElement>(`[data-convert-mode="${name}"]`)!
  fireEvent.click(mode('per-type'))
  flushSync()
  expect(target.querySelector('[data-convert-all-target]')).toBeNull()
  chooser(target)('docs', 'pdf')
  chooser(target)('images', 'webp')
  fireEvent.click(target.querySelector('[data-convert-run]')!)
  await vi.waitFor(() => expect(engine.convertFiles).toHaveBeenCalled())
  const jobs = vi.mocked(engine.convertFiles).mock.calls[0]![0]
  expect(jobs.map((job) => [job.file.name, job.choice!.target.ext])).toEqual([
    ['report.docx', 'pdf'],
    ['photo.png', 'webp'],
  ])
  fireEvent.click(mode('all'))
  flushSync()
  expect(target.querySelector('[data-convert-target="docs"]')).toBeNull()
  expect(target.querySelector('[data-convert-all-target]')).not.toBeNull()
})

it('a changed PDF margin reaches the run', async () => {
  const target = show()
  await add(target, 'photo.png')
  chooseAll(target, 'pdf')
  setValue(target, '[data-convert-page-size]', 'letter', 'change')
  setValue(target, '[data-convert-margin]', '25')
  expect(await runSettings(target)).toMatchObject({ pdf: { pageSize: 'letter', margin: 25 } })
})

it('Add files asks for files with the page’s file picker', async () => {
  const target = show()
  const input = target.querySelector<HTMLInputElement>('[data-convert-input]')!
  const click = vi.spyOn(input, 'click').mockImplementation(() => {})
  fireEvent.click(target.querySelector('[data-convert-add]')!)
  expect(click).toHaveBeenCalledTimes(1)
  // the picked files join the list
  await add(target, 'picked.docx')
  expect(rows(target).map((row) => row[0])).toEqual(['picked.docx'])
})

it('Batch convert takes its kind colour for its accent', () => {
  // docs/spec/shell.md, UI consistency: primary buttons, links and choices in the kind colour
  // it stands in the tools' frame
  expect(show().querySelector('.convert-page > .tool > h1')?.textContent).toBe('Batch convert')
  const source = readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), '../../src/tools/tools.css'),
    'utf8',
  )
  expect(source).toContain('--accent: var(--kind-convert-accent);')
  expect(source).toContain('--accent-dark: var(--kind-convert-accent-hover);')
})
