// SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, within } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'
import { workspace } from './fake-shell.svelte'

vi.mock('../../src/lib/workspace.svelte', async () => {
  const { recent, workspace } = await import('./fake-shell.svelte')
  return {
    workspace,
    recent,
    clearRecent: vi.fn(),
    forgetRecent: vi.fn(),
    setRecentSort: vi.fn(),
    toggleStar: vi.fn(),
    createTab: vi.fn(),
    activate: vi.fn(),
    findTab: vi.fn(),
    openFile: vi.fn(),
    openFiles: vi.fn(),
  }
})
// The template shelf is independent of the music card's real catalogue request.
vi.mock('../../src/components/TemplateShelf.svelte', () => ({ default: () => {} }))
// The Music strip has its own tests (home-music.test.ts).
vi.mock('../../src/components/HomeMusic.svelte', () => ({ default: () => {} }))
vi.mock('@gladoffice/templates', () => ({
  templateLibrary: {
    index: ['presentation', 'poster', 'website'].map((category) => ({ category })),
  },
}))

// The recent sort (a LazySelect) queues its Select's idle load; the idle work tested here is Home's.
vi.mock('@gladoffice/ui/svelte/lazy-select', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadSelectWhenIdle: () => {},
}))

// with 3D on: the 3D card is tested here, its absence in home-3d-off.test.ts
vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: true,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
}))

// the 3D card's count: the sample scenes (none unless a test says so)
const sampleScenes = vi.hoisted(() => ({ scenes: [] as { id: string }[] }))
vi.mock('@gladoffice/model-library/scenes', () => ({
  loadScenes: async () => ({ scenes: sampleScenes.scenes }),
}))

// the SVG Vector card's count: its SVG assets (none unless a test says so)
const svgAssets = vi.hoisted(() => ({ SVG_ASSET_COUNT: 0 }))
vi.mock('@gladoffice/svg/samples', () => svgAssets)

import Home from '../../src/components/Home.svelte'
import { homeCategories as allCategories } from '../../src/file-kind'
import { listHomeCards, readHomeLayout } from '../../src/home-layout'
import { rememberSite } from '@gladoffice/platform/known-sites'
import { setLanguage, t } from '../../src/i18n/runtime.svelte'
import { en } from '../../src/i18n/en'
import { musicLibrary } from '../../src/lib/music-library.svelte'
import { createTab, openFile, openFiles, recent } from '../../src/lib/workspace.svelte'
import { install } from '../../src/lib/install.svelte'
import { ui } from '../../src/lib/ui.svelte'
import { libraries } from '../../src/lib/libraries.svelte'

const homeCards = listHomeCards()
/** the categories with a Home card: the Subtitle editor is on the Other viewers/editors page */
const homeCategories = allCategories.filter(({ id }) => homeCards.some((card) => card === id))

const catalogue = await readFile('../../packages/music-library/library/catalog.json', 'utf8')
// the classical pieces' shards load with the main catalogue (music-library.md, Classical shards)
const classicalPaths = (JSON.parse(catalogue).shards as { collection: string; path: string }[])
  .filter((shard) => shard.collection === 'classical')
  .map((shard) => shard.path)
const classicalParts = await Promise.all(
  classicalPaths.map((path) =>
    readFile(`../../packages/music-library/library/${path}catalog.json`, 'utf8'),
  ),
)
const pieceCount = [catalogue, ...classicalParts].reduce(
  (n, text) => n + (JSON.parse(text).pieces.length as number),
  0,
)
const pictureCount = Object.keys(
  JSON.parse(await readFile('../../packages/templates/assets/library.json', 'utf8')).pictures,
).length
let component: ReturnType<typeof mount> | undefined
let idle: IdleRequestCallback | undefined

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  recent.files = []
  recent.loaded = false
  install.open = false
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  workspace.active = 'home'
  musicLibrary.open = false
  ui.templateLink = undefined
  ui.page = undefined
  history.replaceState(null, '', '#/home')
  idle = undefined
  vi.stubGlobal(
    'requestIdleCallback',
    vi.fn((callback: IdleRequestCallback) => {
      idle = callback
      return 1
    }),
  )
  vi.stubGlobal(
    'cancelIdleCallback',
    vi.fn(() => {
      idle = undefined
    }),
  )
})

afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  await setLanguage('en')
})

function showHome() {
  const target = document.createElement('div')
  document.body.append(target)
  component = mount(Home, { target })
  flushSync()
  return target
}

function runIdle() {
  idle?.({ didTimeout: false, timeRemaining: () => 50 })
  flushSync()
}

it('Home draws its heading first and the rest after the first paint', async () => {
  let frame: FrameRequestCallback | undefined
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn((callback: FrameRequestCallback) => {
      frame = callback
      return 1
    }),
  )
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const target = document.createElement('div')
  document.body.append(target)
  component = mount(Home, { target, props: { staged: true } })
  flushSync()
  expect(target.querySelector('.home-heading h1')?.textContent).toBe(t('slogan'))
  expect(target.querySelector('.create-card')).toBeNull()
  expect(target.querySelector('.site-footer')).toBeNull()
  // the frame callback runs before that frame paints: still only the heading
  frame?.(0)
  flushSync()
  expect(target.querySelector('.create-card')).toBeNull()
  // the task after it runs once the frame has painted
  await vi.advanceTimersByTimeAsync(0)
  flushSync()
  expect(target.querySelectorAll('.create-card').length).toBe(readHomeLayout().cards.length)
  expect(target.querySelector('.site-footer')).not.toBeNull()
})

it("Home takes its scrollbar's room off the inline-end gutter, so the create rows keep their sums", async () => {
  const observed: ((entries: unknown[]) => void)[] = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: (entries: unknown[]) => void) {
        observed.push(callback)
      }
      observe() {}
      disconnect() {}
    },
  )
  const panel = showHome().querySelector<HTMLElement>('#home-panel')!
  const entry = {
    target: panel,
    borderBoxSize: [{ inlineSize: 1366, blockSize: 768 }],
    contentBoxSize: [{ inlineSize: 1351, blockSize: 708 }],
  }
  for (const callback of observed) callback([entry])
  expect(panel.style.getPropertyValue('--home-scrollbar')).toBe('15px')
  const css = await readFile('src/styles.css', 'utf8')
  expect(css).toMatch(/--home-gutter-end: max\(0px, var\(--home-gutter\) - var\(--home-scrollbar/)
  expect(css).toContain('[content-end] minmax(var(--home-gutter-end), 1fr)')
  expect(css).toContain('padding-inline: var(--home-gutter) var(--home-gutter-end);')
})

it('Home lazily shows the catalogue piece count, switches its language and opens the music library', async () => {
  const pending = new Map<string, (response: Response) => void>()
  const fetcher = vi.fn(
    (url: string) =>
      new Promise<Response>((resolve) => {
        pending.set(url.split('/library/')[1]!, resolve)
      }),
  )
  const respond = (path: string, text: string) => pending.get(path)!(new Response(text))
  vi.stubGlobal('fetch', fetcher)
  workspace.active = 'doc-1'
  const target = showHome()
  expect(idle).toBeUndefined()
  expect(fetcher).not.toHaveBeenCalled()

  // Return from an editor: Home paints its cards before its idle work starts.
  workspace.active = 'home'
  flushSync()
  const badge = () => target.querySelector('.create-slot:has(.create-card.music) .card-templates')
  expect(target.querySelector('.create-card.music')).not.toBeNull()
  expect(badge()?.textContent).toBe('Music library')
  expect(fetcher).not.toHaveBeenCalled()
  runIdle()
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1))
  expect(fetcher.mock.calls[0]?.[0]).toMatch(/\/music-library\/library\/catalog\.json$/)
  expect(badge()?.textContent).toBe('Music library')

  respond('catalog.json', catalogue)
  // the classical shards load together, after the main catalogue names them
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1 + classicalParts.length))
  classicalPaths.forEach((path, i) => respond(`${path}catalog.json`, classicalParts[i]!))
  await vi.waitFor(() =>
    expect(badge()?.textContent).toBe(
      `${new Intl.NumberFormat('en-US').format(pieceCount)} pieces`,
    ),
  )
  await setLanguage('fr')
  flushSync()
  expect(badge()?.textContent).toBe(`${new Intl.NumberFormat('fr-FR').format(pieceCount)} morceaux`)
  await setLanguage('zh-TW')
  flushSync()
  expect(badge()?.textContent).toBe(`${new Intl.NumberFormat('zh-TW').format(pieceCount)}首樂曲`)
  // a language switch fetches nothing again
  expect(fetcher).toHaveBeenCalledTimes(1 + classicalParts.length)

  const button = within(target).getByRole('link', { name: badge()!.textContent! })
  expect(button.getAttribute('href')).toBe('#/music-lib')
  expect(button.title).toBe(t('openMusicLibrary'))
  expect(button.closest('.create-card')).toBeNull()
  await fireEvent.click(button)
  expect(createTab).not.toHaveBeenCalled()
  expect(musicLibrary.open).toBe(true)
  expect(location.hash).toBe('#/music-lib')
})

it('leaving Home cancels its pending music catalogue load', () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  showHome()
  expect(idle).toBeTypeOf('function')
  workspace.active = 'doc-1'
  flushSync()
  expect(cancelIdleCallback).toHaveBeenCalledWith(1)
  expect(idle).toBeUndefined()
  expect(fetcher).not.toHaveBeenCalled()
})

it('Home template count buttons open their categories without creating a document', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(catalogue)),
  )
  const target = showHome()
  runIdle()
  // each opens its editor's entry in the gallery (docs/spec/shell.md, Category groups)
  for (const [id, params, name] of [
    // the name starts with the count it shows (accessibility.md, Label in name)
    ['slides', 'category=presentation', '1 templates: see the Presentation templates'],
    ['design', 'category=designs', '1 templates: see the Design templates'],
    ['web', 'category=website-app', '1 templates: see the Website & App templates'],
  ] as const) {
    const slot = target.querySelector(`.create-card.${id}`)!.closest('.create-slot')! as HTMLElement
    const link = await within(slot).findByRole('link', { name })
    expect(link.textContent).toBe('1 templates')
    expect(link.title).toBe('Open the template library')
    expect(link.closest('.create-card')).toBeNull()
    await fireEvent.click(link)
    flushSync()
    expect(ui.templateLink).toEqual({ params })
    expect(createTab).not.toHaveBeenCalled()
  }
})

it('Home create cards and template counts are links to their routes', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(catalogue)),
  )
  const target = showHome()
  runIdle()
  const cards = [...target.querySelectorAll<HTMLAnchorElement>('.create-card')]
  expect(cards.map((card) => [card.tagName, card.getAttribute('href')])).toEqual(
    [
      ...[
        'doc',
        'sheet',
        'slides',
        'design',
        'site',
        'video',
        'pdf',
        'image',
        'svg',
        'text',
        'music',
        'audio',
        '3d',
      ].map((type) => `#/new/${type}`),
      '#/viewers',
      '#/convert',
    ].map((href) => ['A', href]),
  )
  // the card's actions are its siblings, never inside the link
  for (const card of cards) expect(card.querySelector('a, button')).toBeNull()
  const counts = await vi.waitFor(() => {
    // the template counts; the image count has its own test
    const found = [
      ...target.querySelectorAll<HTMLAnchorElement>(
        'a.card-templates:not(.image, .svg, .audio, .music)',
      ),
    ]
    expect(found).toHaveLength(4)
    return found
  })
  expect(counts.map((link) => link.getAttribute('href'))).toEqual([
    '#/templates?category=presentation',
    '#/templates?category=designs',
    '#/templates?category=website-app',
    '#/templates?category=videos',
  ])
  // a modified click is the browser's: no document, no gallery
  for (const link of [cards[3]!, counts[0]!]) {
    const ctrl = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
    link.dispatchEvent(ctrl)
    expect(ctrl.defaultPrevented).toBe(false)
  }
  expect(createTab).not.toHaveBeenCalled()
  expect(ui.templateLink).toBeUndefined()
  // a plain click makes the document in place
  const plain = new MouseEvent('click', { bubbles: true, cancelable: true })
  cards[3]!.dispatchEvent(plain)
  expect(plain.defaultPrevented).toBe(true)
  expect(createTab).toHaveBeenCalledTimes(1)
})

it("Home's 3D card counts the sample scenes", async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(catalogue)),
  )
  sampleScenes.scenes = [{ id: 'scene-desk-lamp' }, { id: 'scene-picnic' }]
  try {
    const target = showHome()
    runIdle()
    const link = await vi.waitFor(() => {
      const found = target.querySelector<HTMLAnchorElement>(
        '.create-slot:has(.create-card.scene3d) a.card-templates',
      )
      expect(found).not.toBeNull()
      return found!
    })
    expect(link.textContent).toBe('2 templates')
    expect(link.getAttribute('href')).toBe('#/new/3d?scenes')
    expect(link.closest('.create-card')).toBeNull()
    // a modified click is the browser's; a plain one opens the scene list in a new 3D tab
    const ctrl = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
    link.dispatchEvent(ctrl)
    expect(ctrl.defaultPrevented).toBe(false)
    expect(createTab).not.toHaveBeenCalled()
    await fireEvent.click(link)
    expect(createTab).toHaveBeenCalledWith('scene3d', undefined, undefined, true, 'scenes')
    expect(ui.templateLink).toBeUndefined()
  } finally {
    sampleScenes.scenes = []
  }
  // without a scene the card has no count
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  const empty = showHome()
  runIdle()
  await vi.waitFor(() =>
    expect(
      empty.querySelectorAll('a.card-templates:not(.image, .svg, .audio, .music)'),
    ).toHaveLength(4),
  )
  expect(empty.querySelector('.create-slot:has(.create-card.scene3d) a.card-templates')).toBeNull()
})

it('the svg card counts assets', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(catalogue)),
  )
  // the samples and the library together (svg-editor.md, SVG assets)
  svgAssets.SVG_ASSET_COUNT = 1284
  try {
    const target = showHome()
    // from the first paint, with the library's name until the count loads (no layout jump)
    const link = target.querySelector<HTMLAnchorElement>(
      '.create-slot:has(.create-card.svg) a.card-templates',
    )!
    expect(link).not.toBeNull()
    expect(link.textContent).toBe('SVG asset library')
    runIdle()
    await vi.waitFor(() => expect(link.textContent).toBe('1,284 assets'))
    expect(link.title).toBe('Open the SVG asset library')
    // a click opens the SVG asset library at its own address, with no new tab
    expect(link.getAttribute('href')).toBe('#/svg-lib')
    expect(fireEvent.click(link)).toBe(false)
    flushSync()
    expect(libraries.view?.library).toBe('svg-assets')
    expect(location.hash).toBe('#/svg-lib')
    expect(createTab).not.toHaveBeenCalled()
  } finally {
    libraries.view = undefined
    svgAssets.SVG_ASSET_COUNT = 0
  }
})

it('the image card counts the image library and links to it', async () => {
  const target = showHome()
  // from the first paint: a number the catalogue build wrote, no request
  const link = target.querySelector<HTMLAnchorElement>(
    '.create-slot:has(.create-card.image) a.card-templates',
  )!
  expect(link).not.toBeNull()
  expect(link.textContent).toBe(`${pictureCount.toLocaleString('en')} images`)
  expect(link.title).toBe('Open the image library')
  expect(link.closest('.create-card')).toBeNull()
  // the locale's number format
  await setLanguage('de')
  flushSync()
  expect(link.textContent).toContain(pictureCount.toLocaleString('de'))
})

it('the audio card counts the sound effects and links to them', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(catalogue)),
  )
  // the number is the length of the list the Audio editor offers, not a typed-in figure
  const { SFX_IDS } = await import('@gladoffice/music-core/sfx-ids')
  const target = showHome()
  const selector = '.create-slot:has(.create-card.audio) a.card-templates'
  // the pill is there from the first paint with the library's name; the list loads once
  // Home is idle and its length replaces the name (no layout jump)
  const link = target.querySelector<HTMLAnchorElement>(selector)!
  expect(link).not.toBeNull()
  expect(link.textContent).toBe('Sound library')
  runIdle()
  await vi.waitFor(() =>
    expect(link.textContent).toBe(`${SFX_IDS.length.toLocaleString('en')} sounds`),
  )
  expect(link.title).toBe('Open the sound library')
  expect(link.closest('.create-card')).toBeNull()
  // the locale's number format and label
  await setLanguage('de')
  flushSync()
  expect(link.textContent).toContain(SFX_IDS.length.toLocaleString('de'))
  expect(link.textContent).not.toContain('sound effects')
})

it('a failed music count request leaves the library button working without a false count', async () => {
  const fetcher = vi.fn(async () => new Response(null, { status: 503 }))
  vi.stubGlobal('fetch', fetcher)
  const target = showHome()
  runIdle()
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1))
  expect(
    target.querySelector('.create-slot:has(.create-card.music) .card-templates')?.textContent,
  ).toBe('Music library')
  await fireEvent.click(within(target).getByRole('link', { name: 'Music library' }))
  expect(musicLibrary.open).toBe(true)
  expect(location.hash).toBe('#/music-lib')
})

it('format bubbles paint without measuring layout and still explain clipped formats', () => {
  const measure = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
  const target = showHome()
  expect(measure).not.toHaveBeenCalled()
  measure.mockRestore()
  const bubble = target.querySelector<HTMLButtonElement>('.card-formats.docs')!
  bubble.focus()
  flushSync()
  expect(
    within(document.body).getByRole('tooltip').querySelector('.card-format-tooltip-label')
      ?.textContent,
  ).toBe(`Opens: ${homeCategories.find(({ id }) => id === 'docs')!.opens.join(' ')}`)
})

it('format bubbles immediately explain every format on hover and update their language', async () => {
  const target = showHome()
  const labels = () =>
    [
      ...within(document.body).getByRole('tooltip').querySelectorAll('.card-format-tooltip-label'),
    ].map((line) => line.textContent)
  for (const category of homeCategories) {
    for (const [type, lines] of [
      ['opens', [`Opens: ${category.opens.join(' ')}`]],
      [
        'savesAndExports',
        [
          // the exports first, then the saves; a line without formats is left out
          ...(category.exports.length ? [`Exports: ${category.exports.join(' ')}`] : []),
          `Saves: ${category.saves.join(' ')}`,
        ],
      ],
    ] as const) {
      const bubble = target.querySelector<HTMLButtonElement>(
        `.card-formats.${category.id}[data-formats="${type}"]`,
      )!
      expect(bubble.hasAttribute('title')).toBe(false)
      fireEvent.pointerEnter(bubble)
      flushSync()
      const tip = within(document.body).getByRole('tooltip')
      expect(labels()).toEqual(lines)
      expect(tip.querySelector('.card-format-tooltip-hint')?.textContent).toBe(
        'Click to create a new file',
      )
      expect(bubble.getAttribute('aria-describedby')).toBe(tip.id)
      fireEvent.pointerLeave(bubble)
      flushSync()
      expect(within(document.body).queryByRole('tooltip')).toBeNull()
    }
  }
  const docs = homeCategories.find(({ id }) => id === 'docs')!
  const bubble = target.querySelector<HTMLButtonElement>(
    '.card-formats.docs[data-formats="savesAndExports"]',
  )!
  bubble.focus()
  flushSync()
  await setLanguage('fr')
  flushSync()
  expect(labels()).toEqual([
    t('formatsExportTooltip', { formats: docs.exports.join(' ') }),
    t('formatsSavesTooltip', { formats: docs.saves.join(' ') }),
  ])
  expect(labels()[1]).not.toBe(`Saves: ${docs.saves.join(' ')}`)
  await setLanguage('ar')
  flushSync()
  const formats = [...within(document.body).getByRole('tooltip').querySelectorAll('bdi')]
  expect(formats.map((list) => list.dir)).toEqual(['ltr', 'ltr'])
  expect(formats.map((list) => list.textContent)).toEqual([
    docs.exports.join(' '),
    docs.saves.join(' '),
  ])
  await setLanguage('en')
})

it('format bubble action labels and pointer hints follow a live language switch', async () => {
  const target = showHome()
  const category = homeCategories.find(({ id }) => id === 'docs')!
  for (const [type, labelKey, clickKey, tapKey, formats] of [
    [
      'opens',
      'formatsOpensLabel',
      'formatsCreateClickHint',
      'formatsCreateTapHint',
      category.opens,
    ],
    [
      'savesAndExports',
      'formatsSavesExportsLabel',
      'formatsCreateClickHint',
      'formatsCreateTapHint',
      [...category.exports, ...category.saves],
    ],
  ] as const) {
    const bubble = target.querySelector<HTMLButtonElement>(
      `.card-formats.docs[data-formats="${type}"]`,
    )!
    const hint = () =>
      within(document.body).getByRole('tooltip').querySelector('.card-format-tooltip-hint')
        ?.textContent
    fireEvent.pointerEnter(bubble)
    flushSync()
    expect(hint()).toBe(en[clickKey])
    await setLanguage('fr')
    flushSync()
    expect(bubble.getAttribute('aria-label')).toBe(
      t(labelKey, { action: t('action_docs'), formats: formats.join(' ') }),
    )
    expect(hint()).toBe(t(clickKey))
    expect(hint()).not.toBe(en[clickKey])
    // the name starts with the extensions the bubble shows (accessibility.md, Label in name)
    expect(bubble.getAttribute('aria-label')!.startsWith(formats.join(' '))).toBe(true)
    vi.useFakeTimers()
    pointer(bubble, 'pointerdown')
    vi.advanceTimersByTime(450)
    flushSync()
    expect(hint()).toBe(t(tapKey))
    expect(hint()).not.toBe(en[tapKey])
    pointer(bubble, 'pointerup')
    bubble.blur()
    pointer(target, 'pointerdown')
    vi.useRealTimers()
    await setLanguage('en')
  }
})

it('format bubbles list each format once, and the tooltip names an alsoSaved export on both lines', () => {
  const target = showHome()
  for (const category of homeCategories) {
    for (const list of target.querySelectorAll(`.card-formats.${category.id} .card-format-list`)) {
      const shown = [...list.children].map((span) => span.textContent)
      expect(shown, category.id).toEqual([...new Set(shown)])
    }
  }
  const svg = homeCategories.find(({ id }) => id === 'svg')!
  expect(svg.exports).toContain('.svg')
  expect(svg.saves).toContain('.svg')
  const end = target.querySelector<HTMLButtonElement>(
    '.card-formats.svg[data-formats="savesAndExports"]',
  )!
  expect(
    [...end.querySelectorAll('.card-format-list > span')].filter((s) => s.textContent === '.svg'),
  ).toHaveLength(1)
  end.focus()
  flushSync()
  const tip = within(document.body).getByRole('tooltip').textContent!
  expect(tip).toContain(`Exports: ${svg.exports.join(' ')}`)
  expect(tip).toContain(`Saves: ${svg.saves.join(' ')}`)
  end.blur()
})

it('format bubbles show their tooltip on focus and dismiss on blur, leave or Escape', () => {
  const target = showHome()
  const bubble = target.querySelector<HTMLButtonElement>('.card-formats.docs')!
  const tip = () => within(document.body).queryByRole('tooltip')
  bubble.focus()
  flushSync()
  expect(tip()).not.toBeNull()
  fireEvent.keyDown(bubble, { key: 'Escape' })
  flushSync()
  expect(tip()).toBeNull()
  expect(bubble.hasAttribute('aria-describedby')).toBe(false)
  bubble.blur()
  bubble.focus()
  flushSync()
  expect(tip()).not.toBeNull()
  bubble.blur()
  flushSync()
  expect(tip()).toBeNull()
  fireEvent.pointerEnter(bubble)
  flushSync()
  expect(tip()).not.toBeNull()
  fireEvent.pointerDown(target)
  flushSync()
  expect(tip()).toBeNull()
})

it('start bubbles create the same new document as their cards', () => {
  const target = showHome()
  for (const category of homeCategories) {
    fireEvent.click(target.querySelector(`.create-card.${category.id}`)!)
    const cardCall = vi.mocked(createTab).mock.calls.at(-1)
    const bubble = target.querySelector<HTMLButtonElement>(
      `.card-formats.${category.id}[data-formats="opens"]`,
    )!
    expect(bubble.getAttribute('aria-label')).toBe(
      `${category.opens.join(' ')} (opens): ${en[`action_${category.id}`]}`,
    )
    fireEvent.click(bubble)
    expect(createTab).toHaveBeenLastCalledWith(...cardCall!)
  }
  expect(createTab).toHaveBeenCalledTimes(26)
  expect(openFiles).not.toHaveBeenCalled()
})

it('end bubbles create the same new document as their cards', () => {
  const target = showHome()
  for (const category of homeCategories) {
    fireEvent.click(target.querySelector(`.create-card.${category.id}`)!)
    const cardCall = vi.mocked(createTab).mock.calls.at(-1)
    const bubble = target.querySelector<HTMLButtonElement>(
      `.card-formats.${category.id}[data-formats="savesAndExports"]`,
    )!
    // the exports first, then the saves, each once (shell.md, Format bubbles)
    expect(bubble.getAttribute('aria-label')).toBe(
      `${[...new Set([...category.exports, ...category.saves])].join(' ')} (saves and exports): ${en[`action_${category.id}`]}`,
    )
    fireEvent.click(bubble)
    expect(createTab).toHaveBeenLastCalledWith(...cardCall!)
  }
  expect(createTab).toHaveBeenCalledTimes(26)
  expect(openFiles).not.toHaveBeenCalled()
})

/** jsdom does not implement PointerEvent's pointerType and coordinates. */
function pointer(node: HTMLElement, type: string, pointerType = 'touch', x = 20, y = 20) {
  fireEvent(
    node,
    Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
      pointerType,
      pointerId: 1,
      button: 0,
      clientX: x,
      clientY: y,
    }),
  )
  flushSync()
}

it('short touch and pen taps perform the bubble action', () => {
  vi.useFakeTimers()
  const target = showHome()
  for (const pointerType of ['touch', 'pen']) {
    for (const type of ['opens', 'savesAndExports']) {
      const bubble = target.querySelector<HTMLButtonElement>(
        `.card-formats.docs[data-formats="${type}"]`,
      )!
      pointer(bubble, 'pointerenter', pointerType)
      pointer(bubble, 'pointerdown', pointerType)
      bubble.focus()
      flushSync()
      expect(within(document.body).queryByRole('tooltip')).toBeNull()
      vi.advanceTimersByTime(449)
      pointer(bubble, 'pointerup', pointerType)
      fireEvent.click(bubble, { detail: 1 })
      vi.advanceTimersByTime(500)
      flushSync()
      expect(within(document.body).queryByRole('tooltip')).toBeNull()
      bubble.blur()
    }
  }
  expect(openFiles).not.toHaveBeenCalled()
  expect(createTab).toHaveBeenCalledTimes(4)
})

it('long presses show the action hint without opening or creating a file', () => {
  vi.useFakeTimers()
  const target = showHome()
  for (const pointerType of ['touch', 'pen']) {
    for (const type of ['opens', 'savesAndExports']) {
      const bubble = target.querySelector<HTMLButtonElement>(
        `.card-formats.docs[data-formats="${type}"]`,
      )!
      pointer(bubble, 'pointerdown', pointerType)
      vi.advanceTimersByTime(450)
      flushSync()
      const tip = within(document.body).getByRole('tooltip')
      expect(tip.querySelector('.card-format-tooltip-hint')?.textContent).toBe('Tap to create')
      const contextMenu = new Event('contextmenu', { bubbles: true, cancelable: true })
      fireEvent(bubble, contextMenu)
      expect(contextMenu.defaultPrevented).toBe(true)
      pointer(bubble, 'pointerup', pointerType)
      pointer(bubble, 'pointerleave', pointerType)
      fireEvent.click(bubble, { detail: 1 })
      flushSync()
      expect(within(document.body).getByRole('tooltip')).toBe(tip)
      pointer(target, 'pointerdown')
      flushSync()
      expect(within(document.body).queryByRole('tooltip')).toBeNull()
      bubble.blur()
    }
  }
  expect(openFiles).not.toHaveBeenCalled()
  expect(createTab).not.toHaveBeenCalled()
})

it('moving, cancelling, blurring or leaving Home cancels a pending long press', () => {
  vi.useFakeTimers()
  const target = showHome()
  const bubble = target.querySelector<HTMLButtonElement>('.card-formats.docs')!
  for (const cancel of [
    () => pointer(bubble, 'pointermove', 'touch', 31, 20),
    () => pointer(bubble, 'pointercancel'),
    () => bubble.blur(),
    () => {
      workspace.active = 'doc-1'
      flushSync()
    },
  ]) {
    pointer(bubble, 'pointerdown')
    bubble.focus()
    vi.advanceTimersByTime(200)
    cancel()
    vi.advanceTimersByTime(500)
    pointer(bubble, 'pointerup')
    fireEvent.click(bubble, { detail: 1 })
    flushSync()
    expect(within(document.body).queryByRole('tooltip')).toBeNull()
    bubble.blur()
    workspace.active = 'home'
    flushSync()
  }
  expect(openFiles).not.toHaveBeenCalled()
  expect(createTab).not.toHaveBeenCalled()
})

it('Home hides every card in one menu and restores the saved layout after remount', async () => {
  let target = showHome()
  expect(within(target).queryByRole('button', { name: /^Hidden \(/ })).toBeNull()
  for (const id of homeCards) {
    const slot = target.querySelector(`.create-card.${id}`)!.closest('.create-slot')!
    fireEvent.click(within(slot as HTMLElement).getByRole('button', { name: /^Hide / }))
    flushSync()
  }
  expect(target.querySelectorAll('.create-card')).toHaveLength(0)
  within(target)
    .getByRole('button', { name: /^Hidden \(/ })
    .focus()
  flushSync()
  expect(within(target).getAllByRole('group')).toHaveLength(homeCards.length)
  fireEvent.click(
    within(within(target).getByRole('group', { name: 'Document' })).getByRole('button', {
      name: 'Restore',
    }),
  )
  flushSync()
  expect(target.querySelectorAll('.create-card')).toHaveLength(1)
  await unmount(component!)
  component = undefined
  target.remove()
  target = showHome()
  expect(target.querySelectorAll('.create-card')).toHaveLength(1)
  expect(target.querySelector('.create-card.docs')).not.toBeNull()
  expect(JSON.parse(localStorage.getItem('gladoffice.home.layout')!).version).toBe(1)
})

it('hidden Home items open without losing their saved hidden choice', () => {
  const target = showHome()
  fireEvent.click(within(target).getByRole('button', { name: 'Hide Code & Text' }))
  fireEvent.click(target.querySelector('#install-hint-dismiss')!)
  flushSync()
  fireEvent.click(within(target).getByRole('button', { name: /^Hidden \(/ }))
  flushSync()
  fireEvent.click(
    within(within(target).getByRole('group', { name: 'Code & Text' })).getByRole('button', {
      name: 'Open',
    }),
  )
  flushSync()
  expect(createTab).toHaveBeenCalledWith('code')
  fireEvent.click(within(target).getByRole('button', { name: /^Hidden \(/ }))
  flushSync()
  fireEvent.click(
    within(within(target).getByRole('group', { name: 'Install GladOffice' })).getByRole('button', {
      name: 'Open',
    }),
  )
  expect(install.open).toBe(true)
  expect(JSON.parse(localStorage.getItem('gladoffice.home.layout')!).hidden).toEqual([
    'code',
    'install',
  ])
})

it('Home sections move and hide with keyboard controls', () => {
  const target = showHome()
  expect(target.querySelector('[draggable="true"]')).toBeNull()
  fireEvent.click(within(target).getByRole('button', { name: 'Move Recent files up' }))
  flushSync()
  expect(JSON.parse(localStorage.getItem('gladoffice.home.layout')!).sections).toEqual([
    'templates',
    'recent',
    'music',
  ])
  fireEvent.click(within(target).getByRole('button', { name: 'Move Recent files up' }))
  flushSync()
  expect(JSON.parse(localStorage.getItem('gladoffice.home.layout')!).sections).toEqual([
    'recent',
    'templates',
    'music',
  ])
  expect(
    (within(target).getByRole('button', { name: 'Move Recent files up' }) as HTMLButtonElement)
      .disabled,
  ).toBe(true)
  fireEvent.click(within(target).getByRole('button', { name: 'Hide Recent files' }))
  flushSync()
  expect(within(target).queryByRole('heading', { name: 'Recent files' })).toBeNull()
  fireEvent.click(within(target).getByRole('button', { name: /^Hidden \(/ }))
  flushSync()
  fireEvent.click(
    within(within(target).getByRole('group', { name: 'Recent files' })).getByRole('button', {
      name: 'Restore',
    }),
  )
  flushSync()
  expect(within(target).getByRole('heading', { name: 'Recent files' })).toBeTruthy()
  expect(JSON.parse(localStorage.getItem('gladoffice.home.layout')!).hidden).toEqual([])
})

it('hidden Templates and Music open their libraries and Recent files has no Open', () => {
  localStorage.setItem(
    'gladoffice.home.layout',
    JSON.stringify({
      version: 1,
      hidden: ['templates', 'music', 'recent'],
      sections: ['templates', 'music', 'recent'],
      cards: homeCards,
    }),
  )
  const target = showHome()
  const row = (name: string) => within(within(target).getByRole('group', { name }))
  fireEvent.click(within(target).getByRole('button', { name: /^Hidden \(/ }))
  flushSync()
  expect(row('Recent files').queryByRole('button', { name: 'Open' })).toBeNull()
  expect(row('Recent files').queryByRole('link', { name: 'Open' })).toBeNull()
  expect(row('Recent files').getByRole('button', { name: 'Restore' })).toBeTruthy()

  const music = row('Music').getByRole('link', { name: 'Open' })
  expect(music.getAttribute('href')).toBe('#/music-lib')
  expect(fireEvent.click(music, { ctrlKey: true })).toBe(true)
  expect(musicLibrary.open).toBe(false)
  expect(fireEvent.click(music)).toBe(false)
  flushSync()
  expect(musicLibrary.open).toBe(true)
  expect(location.hash).toBe('#/music-lib')
  expect(createTab).not.toHaveBeenCalled()

  fireEvent.click(within(target).getByRole('button', { name: /^Hidden \(/ }))
  flushSync()
  const templates = row('Templates').getByRole('link', { name: 'Open' })
  expect(templates.getAttribute('href')).toBe('#/templates')
  expect(fireEvent.click(templates)).toBe(false)
  flushSync()
  expect(ui.templateLink).toEqual({ params: '' })
  // opening a library neither shows nor restores the section
  expect(target.querySelector<HTMLElement>('[data-home-section="templates"]')!.hidden).toBe(true)
  expect(target.querySelector<HTMLElement>('[data-home-section="music"]')!.hidden).toBe(true)
  expect(JSON.parse(localStorage.getItem('gladoffice.home.layout')!).hidden).toEqual([
    'templates',
    'music',
    'recent',
  ])
})

it('the hidden items stay open when a press focuses nothing or a finger lifts', () => {
  vi.useFakeTimers()
  try {
    const target = showHome()
    fireEvent.click(within(target).getByRole('button', { name: 'Hide Document' }))
    flushSync()
    const trigger = within(target).getByRole('button', { name: /^Hidden \(/ })
    const menu = target.querySelector<HTMLElement>('#home-hidden-items')!
    const root = trigger.parentElement!
    const leave = (pointerType: string) => {
      root.dispatchEvent(Object.assign(new Event('pointerleave'), { pointerType }))
      vi.advanceTimersByTime(300)
      flushSync()
    }
    fireEvent.click(trigger)
    flushSync()
    // Safari focuses no button on a press: the focus the trigger had goes nowhere
    fireEvent.focusOut(trigger, { relatedTarget: null })
    flushSync()
    expect(menu.hidden).toBe(false)
    leave('touch')
    expect(menu.hidden).toBe(false)
    leave('mouse')
    expect(menu.hidden).toBe(true)
  } finally {
    vi.useRealTimers()
  }
})

it('Restore all appears with two or more hidden items and restores them all', () => {
  const target = showHome()
  const restoreAll = () => within(target).queryByRole('button', { name: 'Restore all' })
  fireEvent.click(within(target).getByRole('button', { name: 'Hide Document' }))
  flushSync()
  fireEvent.click(within(target).getByRole('button', { name: /^Hidden \(/ }))
  flushSync()
  expect(restoreAll()).toBeNull()
  fireEvent.click(within(target).getByRole('button', { name: 'Hide Spreadsheet' }))
  fireEvent.click(within(target).getByRole('button', { name: 'Hide Recent files' }))
  flushSync()
  fireEvent.click(within(target).getByRole('button', { name: /^Hidden \(/ }))
  flushSync()
  const button = restoreAll()!
  expect(button).toBeTruthy()
  // after the rows
  const rows = within(target).getAllByRole('group')
  expect(rows).toHaveLength(3)
  expect(rows.at(-1)!.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  )
  fireEvent.click(button)
  flushSync()
  expect(target.querySelector('.hidden-items-trigger')).toBeNull()
  expect(target.querySelector('.create-card.docs')).not.toBeNull()
  expect(target.querySelector('.create-card.sheets')).not.toBeNull()
  expect(within(target).getByRole('heading', { name: 'Recent files' })).toBeTruthy()
  expect(JSON.parse(localStorage.getItem('gladoffice.home.layout')!).hidden).toEqual([])
})

it("Home's footer is the site footer with every link in a new tab", async () => {
  const target = showHome()
  const footer = target.querySelector('footer.site-footer')!
  const [logo, ...links] = [...footer.querySelectorAll('a')]
  // the logo with its wordmark, Home's own page
  expect(logo!.getAttribute('aria-label')).toBe('GladOffice home')
  expect(logo!.querySelector('.gladoffice-logo-word')).not.toBeNull()
  expect(logo!.getAttribute('aria-current')).toBe('page')
  expect(logo!.hasAttribute('target')).toBe(false)
  expect(links.map((link) => link.textContent)).toEqual([
    'Styles',
    'Help',
    'Licenses',
    'Privacy',
    'About',
    'GitHub',
  ])
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    'styles/',
    'help',
    'licenses',
    'privacy',
    'about',
    'https://github.com/gladoffice/gladoffice',
  ])
  const hint = footer.querySelector('.site-footer-hint')!
  expect(hint.textContent).toBe('opens in a new tab')
  for (const link of links) {
    expect(link.target).toBe('_blank')
    expect(link.rel).toBe('noopener noreferrer')
    expect(link.getAttribute('aria-describedby')).toBe(hint.id)
  }
  await setLanguage('fr')
  flushSync()
  expect(footer.querySelectorAll('a')).toHaveLength(7)
  expect(footer.querySelector('.site-footer-hint')!.textContent).toBe(
    's’ouvre dans un nouvel onglet',
  )
})

it('a hidden Home Music section is listed among the hidden items and restores', () => {
  localStorage.setItem(
    'gladoffice.home.layout',
    JSON.stringify({
      version: 1,
      hidden: ['music'],
      sections: ['templates', 'music', 'recent'],
      cards: homeCards,
    }),
  )
  const target = showHome()
  fireEvent.click(within(target).getByRole('button', { name: /^Hidden \(/ }))
  flushSync()
  fireEvent.click(
    within(within(target).getByRole('group', { name: 'Music' })).getByRole('button', {
      name: 'Restore',
    }),
  )
  flushSync()
  expect(JSON.parse(localStorage.getItem('gladoffice.home.layout')!).hidden).toEqual([])
})

it('a Home layout saved with the picture card keeps the Image card', () => {
  // the Image editor's kind id was picture (shell.md, Stored data from older versions)
  const old = ['picture', ...homeCards.filter((id) => id !== 'image')]
  localStorage.setItem(
    'gladoffice.home.layout',
    JSON.stringify({
      version: 1,
      hidden: ['picture', 'recent'],
      sections: ['templates', 'music', 'recent'],
      cards: old,
    }),
  )
  const layout = readHomeLayout()
  expect(layout.cards).toEqual(['image', ...homeCards.filter((id) => id !== 'image')])
  expect(layout.hidden).toEqual(['image', 'recent'])
})

it('Home create card names start with the title and use Chinese and Japanese punctuation', async () => {
  const target = showHome()
  const card = target.querySelector<HTMLAnchorElement>('.create-card.docs')!
  for (const language of ['zh', 'zh-TW', 'ja'] as const) {
    await setLanguage(language)
    flushSync()

    const title = card.querySelector('.card-title')!.textContent!
    expect(card.getAttribute('aria-label')).toBe(`${title}：${t('action_docs')}`)
  }
})

it('a Home create card is described by the description it shows, which is no part of its name', () => {
  const target = showHome()
  for (const card of target.querySelectorAll<HTMLAnchorElement>('.create-card')) {
    const description = document.getElementById(card.getAttribute('aria-describedby')!)!
    expect(description.classList.contains('card-description'), card.className).toBe(true)
    // beside the link, so its text is no part of the link's text
    expect(card.contains(description), card.className).toBe(false)
    expect(description.parentElement).toBe(card.parentElement)
    expect(card.textContent).not.toContain(description.textContent)
  }
  expect(target.querySelector('.create-card.docs')!.getAttribute('aria-label')).toBe(
    'Document: New Doc',
  )
})

it('Home shows SVG Vector, Audio and one Other viewers/editors card after Image', () => {
  const target = showHome()
  const ids = [...target.querySelectorAll<HTMLElement>('.create-card')].map(
    (card) => card.dataset.kind,
  )
  // Image and SVG before Code & Text (owner, 2026-11-14)
  expect(ids.slice(-8)).toEqual([
    ...['image', 'svg', 'code', 'music', 'audio', 'scene3d', 'viewers', 'convert'],
  ])
  // the Subtitle editor is on the Other viewers/editors page (decision 2026-12-31)
  expect(ids).not.toContain('subtitles')
  // one balanced grid: every card counts (fifteen here with 3D on)
  expect(
    target.querySelector<HTMLElement>('.create-grid')!.style.getPropertyValue('--columns-7'),
  ).toBe(String(Math.ceil(ids.length / Math.ceil(ids.length / 7))))
  // the SVG Vector editor (svg-editor.md, Shell): its card, tile and bubble
  const svg = target.querySelector<HTMLAnchorElement>('.create-card.svg')!
  // the name starts with what the card shows (accessibility.md, Label in name)
  expect(svg.getAttribute('aria-label')).toBe('SVG Vector: New SVG Vector')
  expect(svg.getAttribute('href')).toBe('#/new/svg')
  expect(svg.querySelector('.card-title')?.textContent).toBe('SVG Vector')
  expect(svg.parentElement!.textContent).toContain('Vector drawings, icons and animations')
  expect(svg.querySelector('.file-icon svg.svg')).not.toBeNull()
  expect(
    target.querySelector('.card-formats.svg[data-formats="opens"]')?.getAttribute('aria-label'),
  ).toContain('.svg .ai .lottie .json')
  fireEvent.click(svg)
  expect(createTab).toHaveBeenLastCalledWith('svg')
  const audio = target.querySelector<HTMLAnchorElement>('.create-card.audio')!
  expect(audio.getAttribute('aria-label')).toBe('Audio: New Audio')
  expect(audio.querySelector('.file-icon svg.audio')).not.toBeNull()
  fireEvent.click(audio)
  expect(createTab).toHaveBeenLastCalledWith('audio')
  // Audio's end bubble: what it writes back
  expect(
    target
      .querySelector('.card-formats.audio[data-formats="savesAndExports"]')
      ?.getAttribute('aria-label'),
  ).toContain('.mp3 .wav .m4a .flac .ogg')
  // no card ever shows a viewer's format, but the 3D editor writes GLB (scene3d.md) and an
  // e-book is an export of Docs and Code & Text
  const bubbles = [...target.querySelectorAll('.card-formats:not(.scene3d)')].map((bubble) =>
    bubble.getAttribute('aria-label'),
  )
  for (const format of ['.zip', '.ttf', '.eml', '.ics', '.ipynb', '.glb'])
    for (const label of bubbles) expect(label).not.toContain(format)
})

it('Home has a Video card that opens a 16:9 video document', () => {
  const target = showHome()
  const ids = [...target.querySelectorAll<HTMLElement>('.create-card')].map(
    (card) => card.dataset.kind,
  )
  expect(ids.slice(ids.indexOf('web'), ids.indexOf('web') + 3)).toEqual(['web', 'movie', 'pdf'])
  const video = target.querySelector<HTMLAnchorElement>('.create-card.movie')!
  expect(video.getAttribute('href')).toBe('#/new/video')
  expect(video.getAttribute('aria-label')).toBe('Video: New Video')
  expect(video.querySelector('.card-title')?.textContent).toBe('Video')
  // no Preview label: Video ships in Alpha (architecture.md, Feature switches)
  expect(video.querySelector('.card-heading')?.textContent?.trim()).toBe('Video')
  expect(target.querySelector('.preview-label')).toBeNull()
  const videoDescription = video.parentElement!.querySelector('.card-description')!
  expect(videoDescription.textContent).toBe(
    'Animated and motion-graphics videos, with a timeline and sound',
  )
  // a description clamped to two lines keeps its full text in the title of the room it
  // lies over (the description itself lets clicks through to the card)
  for (const card of target.querySelectorAll<HTMLElement>('.create-card'))
    expect(card.querySelector<HTMLElement>('.card-description-room')!.title).toBe(
      card.parentElement!.querySelector('.card-description')!.textContent,
    )
  // its own tile, never the Video viewer's
  expect(video.querySelector('.file-icon svg.movie')).not.toBeNull()
  expect(video.querySelector('.file-icon svg.video')).toBeNull()
  for (const [type, formats] of [
    ['opens', '.glad (opens)'],
    ['savesAndExports', '.mp4 .webm .gif .apng .webp .html .png .jpg .pdf .svg .glad'],
  ])
    expect(
      target
        .querySelector(`.card-formats.movie[data-formats="${type}"]`)
        ?.getAttribute('aria-label'),
    ).toContain(formats)
  fireEvent.click(video)
  expect(createTab).toHaveBeenLastCalledWith('design', undefined, undefined, true, undefined, {
    kind: 'video',
    width: 1920,
    height: 1080,
    name: 'Untitled video',
  })
})

it('the Other viewers/editors card is a link to the viewers page and has no format bubbles', () => {
  const target = showHome()
  const card = target.querySelector<HTMLAnchorElement>('.create-card.viewers')!
  expect(card.getAttribute('href')).toBe('#/viewers')
  expect(card.textContent).toContain('Other viewers/editors')
  expect(card.parentElement!.textContent).toContain(
    'Subtitles, e-books, archives, fonts, email, calendars, notebooks, video, 3D models and any file as hex',
  )
  expect(card.querySelector('.file-icon svg.viewers')).not.toBeNull()
  const slot = card.closest('.create-slot')!
  expect(slot.querySelector('.card-formats, .card-templates')).toBeNull()
  // Hide and Move like the other cards
  expect(
    within(slot as HTMLElement).getByRole('button', { name: 'Hide Other viewers/editors' }),
  ).toBeTruthy()
  expect(slot.querySelector('.card-move-left')).not.toBeNull()
  // a modified click is the browser's; a plain one opens the page in place, no document
  const ctrl = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
  card.dispatchEvent(ctrl)
  expect(ctrl.defaultPrevented).toBe(false)
  expect(ui.page).toBeUndefined()
  fireEvent.click(card)
  expect(ui.page).toBe('viewers')
  expect(location.hash).toBe('#/viewers')
  expect(createTab).not.toHaveBeenCalled()
})

it('Home ends with Other viewers/editors and Batch convert, both page cards from the registry', () => {
  const target = showHome()
  const cards = [...target.querySelectorAll<HTMLAnchorElement>('.create-card')]
  expect(cards.slice(-2).map((card) => card.dataset.kind)).toEqual(['viewers', 'convert'])
  const card = target.querySelector<HTMLAnchorElement>('.create-card.convert')!
  expect(card.getAttribute('href')).toBe('#/convert')
  expect(card.querySelector('.card-title')?.textContent).toBe('Batch convert')
  expect(card.parentElement!.textContent).toContain(
    'Convert many files at once: documents, sheets, images, sound and more',
  )
  expect(card.querySelector('.file-icon svg.convert')).not.toBeNull()
  const slot = card.closest('.create-slot') as HTMLElement
  // no format bubbles, no template count; Hide and Move like the other cards
  expect(slot.querySelector('.card-formats, .card-templates')).toBeNull()
  expect(within(slot).getByRole('button', { name: 'Hide Batch convert' })).toBeTruthy()
  expect(slot.querySelector('.card-move-left')).not.toBeNull()
  // a plain click opens the page in Home's place; a modified one is the browser's
  const ctrl = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
  card.dispatchEvent(ctrl)
  expect(ctrl.defaultPrevented).toBe(false)
  fireEvent.click(card)
  expect(ui.page).toBe('convert')
  expect(location.hash).toBe('#/convert')
  expect(createTab).not.toHaveBeenCalled()
})

it('Website content comes in when Home is shown again after a website was connected', () => {
  const target = showHome()
  const card = () => target.querySelector<HTMLAnchorElement>('.create-card.content')
  expect(card()).toBeNull()
  ui.page = 'convert'
  flushSync()
  rememberSite({ repository: 'ada/bakery' })
  ui.page = undefined
  flushSync()
  const kinds = [...target.querySelectorAll<HTMLElement>('.create-card')].map((c) => c.dataset.kind)
  expect(kinds[kinds.indexOf('web') + 1]).toBe('content')
  expect(card()!.getAttribute('href')).toBe('#/content?repository=ada%2Fbakery')
  expect(card()!.querySelector('.file-icon svg.content')).not.toBeNull()
  fireEvent.click(card()!)
  expect([ui.page, ui.pageQuery]).toEqual(['content', 'repository=ada%2Fbakery'])
  expect(location.hash).toBe('#/content?repository=ada%2Fbakery')
  expect(createTab).not.toHaveBeenCalled()
})

it('Home shows a website that another browser tab connected', () => {
  const target = showHome()
  const href = () =>
    target.querySelector('.create-card[data-kind="content"]')?.getAttribute('href')
  const elsewhere = (repository: string) => {
    rememberSite({ repository })
    window.dispatchEvent(new StorageEvent('storage', { key: 'gladoffice.content.sites' }))
    flushSync()
  }
  expect(href()).toBeUndefined()
  elsewhere('ada/bakery')
  expect(href()).toBe('#/content?repository=ada%2Fbakery')
  elsewhere('ada/shop')
  expect(href()).toBe('#/content')
})

it('a Home layout saved before Audio, SVG, 3D and Video gets them in place and Other viewers/editors last', () => {
  const before = homeCards.filter(
    (id) => !['movie', 'svg', 'audio', 'scene3d', 'viewers', 'convert'].includes(id),
  )
  const moved = [before[1]!, before[0]!, ...before.slice(2)]
  localStorage.setItem(
    'gladoffice.home.layout',
    JSON.stringify({
      version: 1,
      hidden: ['docs'],
      sections: ['templates', 'music', 'recent'],
      cards: moved,
    }),
  )
  expect(readHomeLayout()).toMatchObject({
    hidden: ['docs'],
    // Video after Website & App, wherever that was moved
    cards: [
      ...moved.slice(0, 5),
      'movie',
      ...moved.slice(5, 7),
      'svg',
      ...moved.slice(7),
      'audio',
      'scene3d',
      'viewers',
      'convert',
    ],
  })
})

it('a Home layout saved before Music gets Music right after Templates', () => {
  const cards = homeCards
  for (const [saved, sections] of [
    [
      ['templates', 'recent'],
      ['templates', 'music', 'recent'],
    ],
    [
      ['recent', 'templates'],
      ['recent', 'templates', 'music'],
    ],
    [
      ['music', 'recent', 'templates'],
      ['music', 'recent', 'templates'],
    ],
  ]) {
    localStorage.setItem(
      'gladoffice.home.layout',
      JSON.stringify({ version: 1, hidden: ['templates'], sections: saved, cards }),
    )
    expect(readHomeLayout()).toEqual({ version: 1, hidden: ['templates'], sections, cards })
  }
  for (const sections of [
    ['templates', 'music'],
    ['music', 'music', 'recent'],
    ['templates', 'x', 'recent'],
  ]) {
    localStorage.setItem(
      'gladoffice.home.layout',
      JSON.stringify({ version: 1, hidden: [], sections, cards }),
    )
    expect(readHomeLayout().sections).toEqual(['templates', 'music', 'recent'])
  }
})

it('Home choices remain usable when browser storage is blocked', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  const target = showHome()
  fireEvent.click(within(target).getByRole('button', { name: 'Hide Document' }))
  flushSync()
  within(target)
    .getByRole('button', { name: /^Hidden \(/ })
    .focus()
  flushSync()
  fireEvent.click(within(target).getByRole('button', { name: 'Restore' }))
  flushSync()
  expect(target.querySelector('.create-card.docs')).not.toBeNull()
  expect(within(target).queryByRole('button', { name: /^Hidden \(/ })).toBeNull()
  vi.restoreAllMocks()
})

it('Home uses its default layout when stored choices are invalid', async () => {
  const cards = homeCards
  for (const saved of [
    '{unfinished',
    JSON.stringify({ version: 2, hidden: ['docs'], sections: ['recent', 'templates'], cards }),
    JSON.stringify({ version: 1, hidden: ['docs'], sections: [], cards }),
    JSON.stringify({
      version: 1,
      hidden: ['docs'],
      sections: ['templates', 'recent'],
      cards: Array(8).fill('docs'),
    }),
    JSON.stringify({
      version: 1,
      hidden: ['docs'],
      sections: ['templates', 'recent'],
      cards: cards.slice(1),
    }),
  ]) {
    localStorage.setItem('gladoffice.home.layout', saved)
    const target = showHome()
    expect(target.querySelectorAll('.create-card')).toHaveLength(homeCards.length)
    expect(within(target).getByRole('heading', { name: 'Recent files' })).toBeTruthy()
    expect(within(target).queryByRole('button', { name: /^Hidden \(/ })).toBeNull()
    await unmount(component!)
    component = undefined
    target.remove()
  }
})

it('an empty Recent files list shows one quiet line', () => {
  recent.loaded = true
  recent.files = []
  const target = showHome()
  const list = target.querySelector('#recent-list')!
  const line = list.querySelector('.empty-recents')!
  expect(line.tagName).toBe('P')
  expect(line.textContent).toBe('Files you have opened will appear here.')
  expect(line.children).toHaveLength(0)
  expect(list.querySelector('svg, strong')).toBeNull()
})

const recentText = (name: string) => ({
  id: name,
  name,
  mimeType: 'text/plain',
  size: name.length,
  head: new TextEncoder().encode(name),
  lastModified: 0,
  accessedAt: 0,
})

it('Recent files show and open while the rest of the list is still read', () => {
  recent.files = [recentText('budget.txt')]
  const target = showHome()
  expect(target.querySelector('.recent-file-name')?.textContent).toBe('budget.txt')
  expect(target.querySelector('.loading-recents')?.textContent).toBe(t('loadingFiles'))
  // it would not forget the files still missing
  const texts = [...target.querySelectorAll('button')].map((button) => button.textContent?.trim())
  expect(texts).not.toContain(t('clearHistory'))
})

it('files that join while the list builds never move the row under the pointer', () => {
  recent.files = ['b.txt', 'd.txt'].map(recentText)
  const target = showHome()
  const list = target.querySelector<HTMLElement>('#recent-list')!
  const names = () =>
    [...list.querySelectorAll('.recent-file-name')].map((name) => name.textContent)
  const show = (...files: string[]) => {
    recent.files = files.map(recentText)
    flushSync()
  }
  // not announced again for every file
  expect(list.getAttribute('aria-live')).toBe('off')
  show('a.txt', 'b.txt', 'd.txt')
  expect(names()).toEqual(['a.txt', 'b.txt', 'd.txt'])
  fireEvent.pointerEnter(list)
  show('a.txt', 'b.txt', 'c.txt', 'd.txt')
  show('0.txt', 'a.txt', 'b.txt', 'c.txt', 'd.txt')
  expect(names()).toEqual(['a.txt', 'b.txt', 'd.txt', 'c.txt', '0.txt'])
  // still while the pointer rests on the whole list; in order once it leaves
  recent.loaded = true
  flushSync()
  expect(list.getAttribute('aria-live')).toBe('polite')
  expect(names()).toEqual(['a.txt', 'b.txt', 'd.txt', 'c.txt', '0.txt'])
  fireEvent.pointerLeave(list)
  flushSync()
  expect(names()).toEqual(['0.txt', 'a.txt', 'b.txt', 'c.txt', 'd.txt'])
  // a whole list follows every change at once
  fireEvent.pointerEnter(list)
  show('d.txt', '0.txt')
  expect(names()).toEqual(['d.txt', '0.txt'])
})

it('Home recent search filters as typed with a plain inset magnifier', () => {
  recent.loaded = true
  recent.files = ['budget.txt', 'meeting.txt'].map(recentText)
  const target = showHome()
  const input = within(target).getByRole('searchbox', { name: 'Find a recent file' })
  expect(target.querySelectorAll('.recent-file')).toHaveLength(2)
  fireEvent.input(input, { target: { value: 'budget' } })
  flushSync()
  expect(target.querySelectorAll('.recent-file')).toHaveLength(1)
  expect(target.querySelector('.recent-file-name')?.textContent).toBe('budget.txt')
  const field = input.closest('label')!
  expect(field.lastElementChild?.getAttribute('data-icon')).toBe('search')
  expect(field.querySelector('button')).toBeNull()
  fireEvent.input(input, { target: { value: 'missing' } })
  flushSync()
  expect(within(target).getByText('No matching files')).toBeTruthy()
  fireEvent.input(input, { target: { value: '' } })
  flushSync()
  expect(target.querySelectorAll('.recent-file')).toHaveLength(2)
})

// docs/spec/shell.md, Icon hover motion
it("Home's arrows, x, magnifiers and play triangle carry their motion", () => {
  recent.loaded = true
  recent.files = [recentText('budget.txt')]
  const target = showHome()
  const motion = (selector: string) =>
    [...target.querySelectorAll(selector)].map((control) =>
      control.querySelector('svg')?.getAttribute('data-icon-motion'),
    )
  const cards = target.querySelectorAll('.create-card').length
  expect(motion('.card-hide')).toEqual(Array(cards).fill('close'))
  expect(motion('.card-move-left')).toEqual(Array(cards - 1).fill('arrow-left'))
  expect(motion('.card-move-right')).toEqual(Array(cards - 1).fill('arrow-right'))
  expect(motion('.recent-section .home-section-tools button')).toEqual([
    'arrow-up',
    'arrow-down',
    'close',
  ])
  expect(motion('.recent-remove')).toEqual(['close'])
  expect(motion('#install-hint-dismiss')).toEqual(['close'])
  expect(motion('label.search-field')).toEqual(['search'])
  // not the kind icons, the favourite star, the open button or the install hint's own icon
  for (const selector of ['.create-card .file-tile', '.recent-file', '.recent-star', '.home-open'])
    expect(
      target.querySelector(`${selector} [data-icon-motion], ${selector}[data-icon-motion]`),
      selector,
    ).toBeNull()
  expect(target.querySelector('#install-hint > svg')?.hasAttribute('data-icon-motion')).toBe(false)
})

it('in Safari the install hint adds the 7-day sentence after its own', () => {
  install.copiesExpire = true
  try {
    const target = showHome()
    expect(target.querySelector('.install-hint-text')?.textContent).toBe(
      `${en.installHint} ${en.safariKeepsCopies}`,
    )
  } finally {
    install.copiesExpire = false
  }
})

it('Home cards reorder adjacent visible cards and restore hidden cards to their saved places', async () => {
  let target = showHome()
  const order = () =>
    [...target.querySelectorAll<HTMLElement>('.create-card')].map((card) => card.dataset.kind)
  const click = (name: string) => {
    fireEvent.click(within(target).getByRole('button', { name }))
    flushSync()
  }
  expect(within(target).queryByRole('button', { name: 'Move Document left' })).toBeNull()
  expect(within(target).queryByRole('button', { name: 'Move Batch convert right' })).toBeNull()
  expect(within(target).getAllByRole('button', { name: /^Move .* left$/ })).toHaveLength(14)
  expect(within(target).getAllByRole('button', { name: /^Move .* right$/ })).toHaveLength(14)
  click('Move Code & Text left')
  expect(order()).toEqual([
    ...['docs', 'sheets', 'slides', 'design', 'web', 'movie', 'pdf', 'image', 'code', 'svg'],
    ...['music', 'audio', 'scene3d', 'viewers', 'convert'],
  ])
  click('Hide Code & Text')
  click('Move Music & Scores left')
  click('Hidden (1)')
  click('Restore')
  expect(order()).toEqual([
    ...['docs', 'sheets', 'slides', 'design', 'web', 'movie', 'pdf', 'image', 'code', 'music'],
    ...['svg', 'audio', 'scene3d', 'viewers', 'convert'],
  ])
  click('Hide Document')
  expect(within(target).queryByRole('button', { name: 'Move Spreadsheet left' })).toBeNull()
  await unmount(component!)
  component = undefined
  target.remove()
  target = showHome()
  expect(order()).toEqual([
    ...['sheets', 'slides', 'design', 'web', 'movie', 'pdf', 'image', 'code', 'music'],
    ...['svg', 'audio', 'scene3d', 'viewers', 'convert'],
  ])
  click('Hidden (1)')
  click('Restore')
  expect(order()).toEqual([
    ...['docs', 'sheets', 'slides', 'design', 'web', 'movie', 'pdf', 'image', 'code', 'music'],
    ...['svg', 'audio', 'scene3d', 'viewers', 'convert'],
  ])
})

it('Home card move labels follow live language changes', async () => {
  const target = showHome()
  await setLanguage('fr')
  flushSync()
  const move = within(target).getByRole('button', { name: 'Déplacer Document vers la droite' })
  expect(move.title).toBe('Déplacer Document vers la droite')
  fireEvent.click(move)
  flushSync()
  expect(target.querySelector('.create-card')?.getAttribute('data-kind')).toBe('sheets')
  await setLanguage('en')
  flushSync()
  expect(within(target).getByRole('button', { name: 'Move Document left' }).title).toBe(
    'Move Document left',
  )
})

it('Home hidden items show a localized count that follows hiding and restoring', async () => {
  const target = showHome()
  fireEvent.click(within(target).getByRole('button', { name: 'Hide Document' }))
  fireEvent.click(within(target).getByRole('button', { name: 'Hide Spreadsheet' }))
  flushSync()
  const trigger = target.querySelector<HTMLButtonElement>('.hidden-items-trigger')!
  expect(trigger.textContent?.trim()).toBe('Hidden (2)')
  await setLanguage('fr')
  flushSync()
  expect(trigger.textContent?.trim()).toBe('Masqués (2)')
  trigger.focus()
  flushSync()
  fireEvent.click(within(target).getAllByRole('button', { name: 'Restaurer' })[0])
  flushSync()
  expect(trigger.textContent?.trim()).toBe('Masqués (1)')
  await setLanguage('en')
  flushSync()
  trigger.focus()
  flushSync()
  fireEvent.click(within(target).getByRole('button', { name: 'Restore' }))
  flushSync()
  expect(target.querySelector('.hidden-items-trigger')).toBeNull()
})

it("the hidden-items dropdown shares the language menu's pop motion", async () => {
  const target = showHome()
  fireEvent.click(within(target).getByRole('button', { name: 'Hide Document' }))
  flushSync()
  const dropdown = target.querySelector<HTMLElement>('#home-hidden-items')!
  expect(dropdown.classList).toContain('menu-pop')
  expect(dropdown.hidden).toBe(true)
  const language = await readFile('src/components/LanguageMenu.svelte', 'utf8')
  expect(language).toContain('class="language-list menu-pop"')
  // The motion's numbers live in the shared rule only, never in either popup's own.
  const css =
    (await readFile('src/topbar.css', 'utf8')) + (await readFile('src/panels.css', 'utf8'))
  const rules = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)]
  const motion = rules.filter(([, , body]) => /cubic-bezier\(0\.24|scale\(0\.8\)/.test(body!))
  expect(motion.length).toBeGreaterThanOrEqual(3)
  for (const [, selector] of motion) expect(selector).toMatch(/\.menu-pop/)
  expect(rules.some(([, selector]) => /\.menu-pop\b/.test(selector!) && /reduce/.test(css))).toBe(
    true,
  )
})

it("Home's PDF card turns dropped files into a new PDF tab's sources", async () => {
  const tab: { sources?: unknown[] } = {}
  vi.mocked(createTab).mockReturnValue(tab as never)
  const target = showHome()
  const card = target.querySelector<HTMLElement>('.create-card.pdf')!
  expect(card.hasAttribute('data-file-drop')).toBe(true)
  // no other card takes files
  expect(target.querySelectorAll('[data-file-drop]')).toHaveLength(1)
  const files = [
    new File(['%PDF-1.7'], 'a.pdf', { type: 'application/pdf', lastModified: 5 }),
    new File(['png'], 'b.png', { type: 'image/png' }),
  ]
  const drag = (type: string) => {
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', {
      value: { types: ['Files'], files, dropEffect: 'none' },
    })
    card.dispatchEvent(event)
    flushSync()
    return event
  }
  expect(drag('dragenter').defaultPrevented).toBe(true)
  expect(drag('dragover').defaultPrevented).toBe(true)
  expect(card.classList.contains('drop-target')).toBe(true)
  const dropped = drag('drop')
  // the window's drop overlay leaves a handled drop alone
  expect(dropped.defaultPrevented).toBe(true)
  expect(card.classList.contains('drop-target')).toBe(false)
  await vi.waitFor(() => expect(createTab).toHaveBeenCalledOnce())
  expect(vi.mocked(createTab).mock.calls[0]![0]).toBe('pdf')
  // the files are the new tab's sources, never opened (or recorded) on their own
  expect(vi.mocked(createTab).mock.calls[0]![1]).toBeUndefined()
  expect(openFile).not.toHaveBeenCalled()
  const sources = tab.sources as { name: string; bytes: Uint8Array; mimeType: string }[]
  expect(sources.map((file) => file.name)).toEqual(['a.pdf', 'b.png'])
  expect(new TextDecoder().decode(sources[0]!.bytes)).toBe('%PDF-1.7')
  expect(sources[1]!.mimeType).toBe('image/png')
})
