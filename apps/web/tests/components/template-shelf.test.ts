// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { within } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'
import { isVideoCategory } from '@gladoffice/platform/video-categories'
// Load the real gallery before the tests so the first click need not wait for Vitest's transforms.
import '@gladoffice/artboard/gallery'

const video = vi.hoisted(() => ({ enabled: true }))
vi.mock('@gladoffice/platform/features', async (original) => ({
  ...(await original<typeof import('@gladoffice/platform/features')>()),
  get FEATURE_VIDEO() {
    return video.enabled
  },
}))

const dictionaries = vi.hoisted(() => {
  const delayed = () => {
    let release!: () => void
    const ready = new Promise<void>((resolve) => (release = resolve))
    return { ready, release, requested: false }
  }
  return { fr: delayed(), de: delayed() }
})
// Delay the real dictionaries, keeping the strip and its language switch intact.
vi.mock('../../../../packages/artboard/src/i18n/locales/fr', async (original) => {
  dictionaries.fr.requested = true
  await dictionaries.fr.ready
  return original()
})
vi.mock('../../../../packages/artboard/src/i18n/locales/de', async (original) => {
  dictionaries.de.requested = true
  await dictionaries.de.ready
  return original()
})
vi.mock('../../src/lib/workspace.svelte', () => ({ activate: vi.fn(), createTab: vi.fn() }))
vi.mock('../../src/lib/theme.svelte', () => ({ theme: { effective: 'light' } }))
vi.mock('../../src/style-service', () => ({ stylePickerService: async () => undefined }))

const { default: TemplateShelf } = await import('../../src/components/TemplateShelf.svelte')
const { setLanguage } = await import('../../src/i18n/runtime.svelte')
const { setLang, textIn } = await import('../../../../packages/artboard/src/i18n')
const { templateLibrary } = await import('@gladoffice/templates')
const { SHELF_CATEGORIES, SHELF_VIDEO, withShelfVideo } =
  await import('@gladoffice/templates/shelf')
const { homeChips } = await import('../../src/template-counts')

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  dictionaries.fr.release()
  dictionaries.de.release()
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  video.enabled = true
  history.replaceState(null, '', '#/home')
  await setLanguage('en')
  await setLang('en')
})

it('the Home template strip waits for its interface language before showing labels', async () => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  await setLanguage('fr')
  const target = document.createElement('div')
  document.body.append(target)
  component = mount(TemplateShelf, { target })
  flushSync()
  const placeholder = () => {
    expect(target.querySelector('.templates-placeholder')?.textContent).toBe('')
    expect(target.querySelector('[data-strip-row]')).toBeNull()
    expect(target.textContent?.trim()).toBe('')
  }
  placeholder()
  await vi.waitFor(() => expect(dictionaries.fr.requested).toBe(true))
  placeholder()

  dictionaries.fr.release()
  const french = await textIn('fr', 'Presentation')
  await vi.waitFor(() => expect(within(target).getByRole('link', { name: french })).toBeTruthy())
  expect(target.querySelector('.templates-placeholder')).toBeNull()
  expect(within(target).queryByRole('link', { name: 'Presentation' })).toBeNull()
  expect(target.querySelector('[data-strip-row]')?.children.length).toBeGreaterThan(0)

  await setLanguage('de')
  flushSync()
  await vi.waitFor(() => expect(dictionaries.de.requested).toBe(true))
  placeholder()
  dictionaries.de.release()
  const german = await textIn('de', 'Presentation')
  await vi.waitFor(() => expect(within(target).getByRole('link', { name: german })).toBeTruthy())
  expect(within(target).queryByRole('link', { name: french })).toBeNull()
  expect(within(target).queryByRole('link', { name: 'Presentation' })).toBeNull()

  await setLanguage('en')
  await vi.waitFor(() =>
    expect(within(target).getByRole('link', { name: 'Presentation' })).toBeTruthy(),
  )
})

it('Home category chips follow catalogue counts while recommendation cards keep their order', async () => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  const target = document.createElement('div')
  document.body.append(target)
  component = mount(TemplateShelf, { target })
  await vi.waitFor(() => expect(target.querySelector('[data-strip-row]')).toBeTruthy())
  const counts = (category: string) =>
    templateLibrary.index.filter((m) => m.category === category).length
  const expected = [...SHELF_CATEGORIES].sort((a, b) => counts(b) - counts(a))
  const label = (id: string) => (id === 'videos' ? 'Video' : templateLibrary.categoryLabel!(id))
  const chips = [...target.querySelectorAll('.artboard-scroll:not([data-strip-row]) > a')]
  expect(chips.map((chip) => chip.textContent?.trim())).toEqual(homeChips(expected).map(label))
  // the fixed video example follows the mobile app card (shell.md, Home strip)
  const cards = [...target.querySelectorAll('[data-strip-row] [data-testid="template-card"]')]
  expect(cards.map((card) => card.getAttribute('title')?.split(' — ').at(-1))).toEqual(
    withShelfVideo(
      SHELF_CATEGORIES.map((category) => ({ id: category, category })),
      [{ id: SHELF_VIDEO, category: 'mobile-video' }],
    ).map(({ category }) => templateLibrary.categoryLabel!(category)),
  )
  expect(
    cards.find((card) => card.getAttribute('href') === `#/templates/${SHELF_VIDEO}`),
  ).toBeTruthy()
})

it("Home's Video chip follows Mobile App and opens the video group", async () => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  const target = document.createElement('div')
  document.body.append(target)
  component = mount(TemplateShelf, { target })
  await vi.waitFor(() => expect(target.querySelector('[data-strip-row]')).toBeTruthy())
  const chips = [
    ...target.querySelectorAll<HTMLAnchorElement>('.artboard-scroll:not([data-strip-row]) > a'),
  ]
  const at = chips.findIndex((chip) => chip.textContent?.trim() === 'Mobile App')
  expect(chips[at + 1]?.textContent?.trim()).toBe('Video')
  expect(chips[at + 1]?.getAttribute('href')).toBe('#/templates?category=videos')
})

it.each(['on', 'off'])("See all counts the gallery's templates with Video %s", async (state) => {
  video.enabled = state === 'on'
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  const target = document.createElement('div')
  document.body.append(target)
  // jsdom does not implement modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  component = mount(TemplateShelf, { target })
  const seeAll = await within(target).findByRole('link', { name: /^See all / })
  seeAll.click()
  flushSync()
  await vi.dynamicImportSettled()
  const count = await within(target).findByTestId('template-count')
  const listed = templateLibrary.index.filter(
    ({ category }) => state === 'on' || !isVideoCategory(category),
  ).length
  expect(count.textContent).toBe(`${listed} templates`)
  const { CATALOGUE_COUNTS } = await import('@gladoffice/templates')
  expect(seeAll.textContent?.trim()).toBe(
    `See all ${listed.toLocaleString('en')} templates (${CATALOGUE_COUNTS.styles.toLocaleString('en')} styles)`,
  )
})

it('the gallery closes back to where it was opened after Back and Forward', async () => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
  const { ui } = await import('../../src/lib/ui.svelte')
  history.replaceState({ opener: 1 }, '', '#/home')
  const target = document.createElement('div')
  document.body.append(target)
  component = mount(TemplateShelf, { target })
  ;(await within(target).findByRole('link', { name: /^See all / })).click()
  flushSync()
  await vi.waitFor(() => expect(location.hash).toMatch(/^#\/templates/))
  const dialog = target.querySelector<HTMLDialogElement>('#template-gallery')!
  history.back()
  await vi.waitFor(() => expect(dialog.open).toBe(false), { timeout: 8000 })
  history.forward()
  await vi.waitFor(() => expect(location.hash).toMatch(/^#\/templates/))
  // the app's router hands the address back to the gallery, as on Forward
  ui.templateLink = { params: '' }
  flushSync()
  await vi.waitFor(() => expect(dialog.open).toBe(true))
  dialog.close()
  await vi.waitFor(() => expect(history.state).toEqual({ opener: 1 }))
  expect(location.hash).toBe('#/home')
})

it("a new website's project stays through a preview, its links and a reload", async () => {
  for (const observer of ['IntersectionObserver', 'ResizeObserver'])
    vi.stubGlobal(
      observer,
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  const { ui } = await import('../../src/lib/ui.svelte')
  const { readHashRoute, templateRoute } = await import('../../src/file-kind')
  const show = (hash: string) => {
    history.replaceState(null, '', hash)
    ui.templateLink = templateRoute(readHashRoute(hash))
    const target = document.createElement('div')
    document.body.append(target)
    component = mount(TemplateShelf, { target })
    return target
  }
  const links = (target: HTMLElement) =>
    vi.waitFor(() => {
      const all = [...target.querySelectorAll('.backdrop a[href^="#/templates?"]')]
      expect(all.length).toBeGreaterThan(0)
      return all.map((each) => each.getAttribute('href'))
    }, 20_000)

  const gallery = show('#/templates?category=website&project=hugo')
  const card = await vi.waitFor(() => {
    const first = gallery.querySelector<HTMLElement>('#template-gallery a[href^="#/templates/"]')
    expect(first).toBeTruthy()
    return first!
  }, 20_000)
  card.click()
  for (const href of await links(gallery)) expect(href).toContain('project=hugo')
  await vi.waitFor(() => expect(location.hash).toMatch(/^#\/templates\/[^?]+\?project=hugo$/))
  await unmount(component!)
  for (const href of await links(show(location.hash))) expect(href).toContain('project=hugo')
}, 60_000)

it("each Home category chip is a link to its category's address", async () => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  const target = document.createElement('div')
  document.body.append(target)
  component = mount(TemplateShelf, { target })
  await vi.waitFor(() => expect(target.querySelector('[data-strip-row]')).toBeTruthy())
  const chips = [
    ...target.querySelectorAll<HTMLAnchorElement>('.artboard-scroll:not([data-strip-row]) > a'),
  ]
  expect(chips).toHaveLength(SHELF_CATEGORIES.length + 1)
  for (const chip of chips.filter((chip) => chip.textContent?.trim() !== 'Video')) {
    const id = SHELF_CATEGORIES.find(
      (c) => templateLibrary.categoryLabel!(c) === chip.textContent?.trim(),
    )
    expect(chip.getAttribute('href')).toBe(`#/templates?category=${id}`)
    expect(chip.classList.contains('chip')).toBe(true)
  }
  expect(target.querySelector('[data-see-all]')?.getAttribute('href')).toBe('#/templates')
  const cards = [...target.querySelectorAll('[data-strip-row] [data-testid="template-card"]')]
  for (const card of cards) expect(card.getAttribute('href')).toMatch(/^#\/templates\/[^/]+$/)
  // the search's magnifier grows on hover, the cards move nothing (shell.md, Icon hover motion)
  expect(
    target.querySelector('[aria-label="Search templates"] svg')?.getAttribute('data-icon-motion'),
  ).toBe('search')
  expect(target.querySelector('[data-strip-row] [data-icon-motion]')).toBeNull()
})
