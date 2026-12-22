// SPDX-License-Identifier: MIT
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_INDEX as TEMPLATE_INDEX } from './test-catalog'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { templateLibrary } from './index'
import { formatOf } from '../../artboard/src/gallery/sizes'

// the gallery's filter logic over the real catalog; cards without the canvas
vi.mock(
  '../../artboard/src/gallery/TemplateCard.svelte',
  async () => await import('../../artboard/src/gallery/test/CardStub.svelte'),
)

const { default: TemplateGallery } =
  await import('../../artboard/src/gallery/TemplateGallery.svelte')
const { GALLERY_DEFAULTS } = await import('../../artboard/src/gallery/galleryUrl')

afterEach(cleanup)

// building the multilingual search engine takes seconds on a busy machine: do it once,
// before the tests that search (the gallery reuses the same engine). Its index is built on
// the first search (about 3 s on an idle machine, five times that under load), so index a
// Latin query here too: the tests' searches then only wait for their lexicon shards
beforeAll(async () => {
  const { getCatalogSearch } = await import('../../artboard/src/gallery/catalogSearch')
  await (await getCatalogSearch(templateLibrary)).prepare('resume')
}, 120_000)

async function renderGallery(category?: string, view?: { filters: string[]; badges: string[] }) {
  const rendered = render(TemplateGallery, {
    library: templateLibrary,
    onPreview: vi.fn(),
    filters: { ...GALLERY_DEFAULTS, category },
    ...(view ? { view } : {}),
  })
  await waitFor(() => expect(count()).toMatch(/^\d+ templates?$/), { timeout: 15_000 })
  return rendered
}

const cards = () => screen.queryAllByTestId('card')
const count = () => screen.getByTestId('template-count').textContent!.trim()

/** the grid renders the first page of results; the count shows the total */
const PAGE = 48
const expectResults = (n: number) => {
  expect(count()).toBe(n === 1 ? '1 template' : `${n} templates`)
  expect(cards()).toHaveLength(Math.min(n, PAGE))
}

describe('TemplateGallery on the real catalog', () => {
  it('counts the whole catalog and renders only the first page of cards', async () => {
    await renderGallery()
    expectResults(TEMPLATE_INDEX.length)
  })

  it('filters to a single category', async () => {
    await renderGallery('logo')
    const expected = TEMPLATE_INDEX.filter((t) => t.category === 'logo').length
    expect(expected).toBeGreaterThan(0)
    expectResults(expected)
    expect(cards().every((c) => c.getAttribute('data-cat') === 'logo')).toBe(true)
  })

  it('search narrows the results', { timeout: 30_000 }, async () => {
    await renderGallery()
    await fireEvent.input(screen.getByPlaceholderText(/search by name/i), {
      target: { value: 'resume' },
    })
    // the multilingual index loads on first search
    await waitFor(() => expect(count()).toMatch(/^\d+ templates?$/), { timeout: 15_000 })
    expect(cards().length).toBeGreaterThan(0)
    expect(count()).not.toBe(`${TEMPLATE_INDEX.length} templates`)
  })

  it('shows the empty state when nothing matches', { timeout: 30_000 }, async () => {
    await renderGallery()
    await fireEvent.input(screen.getByPlaceholderText(/search by name/i), {
      target: { value: 'zzzqqxnotarealthing' },
    })
    await waitFor(() => expect(screen.getByText('No templates found')).toBeTruthy(), {
      timeout: 15_000,
    })
    expect(cards()).toHaveLength(0)
  })

  it('filters by orientation and by a named size format', async () => {
    await renderGallery()
    const open = () => fireEvent.click(screen.getByRole('button', { name: 'All sizes' }))
    await open()
    const panel = await screen.findByRole('dialog', { name: 'All sizes' })
    await fireEvent.click(panel.querySelector<HTMLInputElement>('[data-size="o:square"] input')!)
    const squares = TEMPLATE_INDEX.filter((t) => {
      const r = t.width / t.height
      return r >= 0.95 && r <= 1.05
    }).length
    expectResults(squares)
    // the button names the choice; a format
    await fireEvent.click(screen.getByRole('button', { name: 'Square' }))
    const formats = await screen.findByRole('dialog', { name: 'Square' })
    const a4 = formats.querySelector('[data-size="f:a4-portrait"]')!
    const n = Number(a4.textContent!.trim().split(/\s+/).pop())
    expect(n).toBeGreaterThan(300)
    await fireEvent.click(a4.querySelector('input')!)
    expectResults(n)
  })

  it('nearly every template has a named size format', () => {
    const other = TEMPLATE_INDEX.filter((t) => formatOf(t) === 'other').length
    expect(other / TEMPLATE_INDEX.length).toBeLessThan(0.03)
  })

  it('filters by author (model provenance)', async () => {
    await renderGallery()
    await fireEvent.click(screen.getByRole('button', { name: 'Made with' }))
    const panel = await screen.findByRole('dialog', { name: 'Made with' })
    // each model once, its efforts summed (docs/spec/author-names.md)
    await fireEvent.click(
      panel.querySelector<HTMLInputElement>('[data-model="Claude Opus 4.8"] input')!,
    )
    const byModel = TEMPLATE_INDEX.filter((t) => t.author?.startsWith('Claude Opus 4.8 ')).length
    expectResults(byModel)
    // Split by effort: the chosen model becomes its efforts; keep one of them
    await fireEvent.click(within(panel).getByRole('button', { name: 'Split by effort' }))
    await fireEvent.click(
      panel.querySelector<HTMLInputElement>('[data-model="Claude Opus 4.8 max"] input')!,
    )
    const xhigh = TEMPLATE_INDEX.filter((t) => t.author === 'Claude Opus 4.8 xhigh').length
    expectResults(xhigh)
    expect(cards().every((c) => c.getAttribute('data-author') === 'Claude Opus 4.8 xhigh')).toBe(
      true,
    )
  })

  it('shows designs in the user’s language first', async () => {
    await renderGallery()
    // English UI: the whole first page is English while English designs remain
    expect(cards().every((c) => c.getAttribute('data-lang') === 'en')).toBe(true)
  })

  // the default gallery has neither (docs/spec/shell.md, Templates); a host may list them
  const ALL_FILTERS = {
    filters: ['language', 'photos'],
    badges: ['author', 'pages'],
  }

  it('shows no language or photo filter by default', async () => {
    await renderGallery()
    expect(screen.queryByRole('button', { name: 'Language of the design' })).toBeNull()
    expect(screen.queryByRole('checkbox', { name: 'No photos needed' })).toBeNull()
  })

  it('filters by the language a design is written in', async () => {
    await renderGallery(undefined, ALL_FILTERS)
    // a long list: the shared menu (docs/spec/shell.md, UI consistency)
    await fireEvent.click(screen.getByRole('button', { name: 'Language of the design' }))
    await fireEvent.click(
      screen
        .getByRole('listbox', { name: 'Language of the design' })
        .querySelector('[data-value="ja"]')!,
    )
    const ja = TEMPLATE_INDEX.filter((t) => t.lang === 'ja').length
    expect(ja).toBeGreaterThan(0)
    expectResults(ja)
    expect(cards().every((c) => c.getAttribute('data-lang') === 'ja')).toBe(true)
  })

  it('can hide templates that need photos', async () => {
    await renderGallery(undefined, ALL_FILTERS)
    await fireEvent.click(screen.getByRole('checkbox', { name: 'No photos needed' }))
    const ready = TEMPLATE_INDEX.filter((t) => !t.photos).length
    expectResults(ready)
    expect(cards().every((c) => !Number(c.getAttribute('data-photos')))).toBe(true)
  })

  it('has no colour filter', async () => {
    // owner decision, 2026-10-31: every template can be recoloured
    await renderGallery()
    expect(screen.queryByRole('group', { name: 'Color' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Blue' })).toBeNull()
  })

  it('lists every category in the library’s order, with translated names', async () => {
    await renderGallery()
    expect(screen.getAllByRole('link', { name: 'Social Post' }).length).toBeGreaterThan(0)
  })
  it('the Looks filter lists the looks in scope with their counts and keeps those templates', async () => {
    await renderGallery('poster')
    const posters = TEMPLATE_INDEX.filter((t) => t.category === 'poster')
    const counts = new Map<string, number>()
    for (const t of posters)
      for (const id of t.looks ?? []) counts.set(id, (counts.get(id) ?? 0) + 1)
    const [id, n] = [...counts].sort((a, b) => b[1] - a[1])[0]!
    await fireEvent.click(screen.getByRole('button', { name: 'Looks' }))
    const panel = await screen.findByRole('dialog', { name: 'Looks' })
    const box = await waitFor(() => {
      const input = panel.querySelector<HTMLInputElement>(`[data-look="${id}"] input`)
      expect(input).toBeTruthy()
      return input!
    })
    // with its number of templates in the category
    expect(panel.querySelector(`[data-look="${id}"]`)!.textContent).toContain(String(n))
    await fireEvent.click(box)
    await waitFor(() => expect(count()).toBe(n === 1 ? '1 template' : `${n} templates`))
    // not part of the search text
    expect(screen.getByPlaceholderText<HTMLInputElement>(/search by name/i).value).toBe('')
  })
  it("the Looks filter has a look per fly-through kind that keeps that kind's fly-through templates", async () => {
    // the templates with a fly-through, by the kind of their fly-through (the index build's fly-through looks)
    const withFlyThrough = TEMPLATE_INDEX.filter((m) =>
      m.looks?.some((id) => id.startsWith('fly-through-')),
    )
    // the kinds' looks; the features' (`fly-through-reveal`, `fly-through-layers`) have a test of their own
    const features = new Set(['fly-through-reveal', 'fly-through-layers'])
    const kinds: Record<string, string[]> = {}
    for (const m of withFlyThrough)
      for (const look of m.looks!.filter(
        (id) => id.startsWith('fly-through-') && !features.has(id),
      ))
        (kinds[look.slice('fly-through-'.length)] ??= []).push(m.id)
    // the first nine fly-through templates (g35374 … g35382) keep their kinds
    const first: Record<string, string[]> = {
      strip: [
        'presentation-the-lantern-below-g35380',
        'presentation-the-listening-walk-g35381',
        'website-pocket-post-parade-g35382',
      ],
      model: [
        'presentation-croissant-tasting-g35378',
        'presentation-rough-ground-rover-g35377',
        'website-chair-in-the-round-g35379',
      ],
      road: [
        'presentation-the-apricot-loop-canvas-g35374c',
        'presentation-the-apricot-loop-g35374',
        'presentation-the-foley-room-g35375',
        'website-spindle-skate-hall-g35376',
      ],
      'canvas-foreground': ['presentation-the-apricot-loop-canvas-g35374c'],
    }
    for (const [kind, ids] of Object.entries(first))
      expect(kinds[kind]).toEqual(expect.arrayContaining(ids))
    await renderGallery()
    await fireEvent.click(screen.getByRole('button', { name: 'Looks' }))
    const panel = await screen.findByRole('dialog', { name: 'Looks' })
    // named as the Fly-through mode names the kinds
    const names: Record<string, string> = {
      strip: 'Platformer',
      model: '3D model',
      road: 'Depth road',
      canvas: '2D canvas',
      'canvas-foreground': 'Slides on a 2D canvas',
      space: '3D space',
      fixed: 'Fixed camera',
    }
    // the kinds are the Fly-through group, whose heading chooses them all
    const heading = await waitFor(() => {
      const found = panel.querySelector<HTMLElement>('[data-look-group="group-fly-through"]')
      expect(found).toBeTruthy()
      return found!
    })
    expect(heading.textContent).toContain('Fly-through')
    expect(heading.getAttribute('aria-pressed')).toBe('false')
    await fireEvent.click(heading)
    await waitFor(() => expect(count()).toBe(`${withFlyThrough.length} templates`))
    // the gallery draws its first page of cards; every one is a fly-through template
    const flyThroughIds = new Set(withFlyThrough.map((m) => m.id))
    expect(cards()).toHaveLength(Math.min(withFlyThrough.length, PAGE))
    expect(cards().every((card) => flyThroughIds.has(card.textContent!.trim()))).toBe(true)
    expect(heading.getAttribute('aria-pressed')).toBe('true')
    await fireEvent.click(heading)
    await waitFor(() => expect(count()).toBe(`${TEMPLATE_INDEX.length} templates`))
    for (const [kind, ids] of Object.entries(kinds)) {
      const row = await waitFor(() => {
        const found = panel.querySelector(`[data-look="fly-through-${kind}"]`)
        expect(found).toBeTruthy()
        return found!
      })
      expect(row.textContent).toContain(names[kind]!)
      expect(row.textContent).toContain(String(ids.length))
      const box = row.querySelector('input')!
      await fireEvent.click(box)
      await waitFor(() =>
        expect(count()).toBe(`${ids.length} template${ids.length === 1 ? '' : 's'}`),
      )
      expect(cards()).toHaveLength(Math.min(ids.length, PAGE))
      expect(cards().every((card) => ids.includes(card.textContent!.trim()))).toBe(true)
      await fireEvent.click(box)
    }
  }, 60_000)
  // owner decision, 2026-11-29 (docs/spec/shell.md, Looks): what a fly-through does, as looks
  it('the Looks filter keeps the zoom reveal and background layer templates', async () => {
    const having = (look: string) =>
      TEMPLATE_INDEX.filter((m) => m.looks?.includes(look)).map((m) => m.id)
    const reveal = having('fly-through-reveal')
    const layers = having('fly-through-layers')
    // FT1's showcase: Rover reveals and has star layers; the platformer templates carry their
    // theme's layers; Lantern Slot Darts does not reveal
    expect(reveal).toEqual(expect.arrayContaining(['presentation-rough-ground-rover-g35377']))
    expect(layers).toEqual(
      expect.arrayContaining([
        'presentation-rough-ground-rover-g35377',
        'presentation-the-lantern-below-g35380',
        'website-pocket-post-parade-g35382',
      ]),
    )
    expect(reveal).not.toContain('presentation-lantern-slot-darts-g39272')
    await renderGallery()
    await fireEvent.click(screen.getByRole('button', { name: 'Looks' }))
    const panel = await screen.findByRole('dialog', { name: 'Looks' })
    for (const [look, name, ids] of [
      ['fly-through-reveal', 'Zoom reveal', reveal],
      ['fly-through-layers', 'Background layers', layers],
    ] as const) {
      const row = await waitFor(() => {
        const found = panel.querySelector(`[data-look="${look}"]`)
        expect(found).toBeTruthy()
        return found!
      })
      expect(row.textContent).toContain(name)
      expect(row.textContent).toContain(String(ids.length))
      const box = row.querySelector('input')!
      await fireEvent.click(box)
      await waitFor(() =>
        expect(count()).toBe(`${ids.length} template${ids.length === 1 ? '' : 's'}`),
      )
      expect(cards().every((card) => ids.includes(card.textContent!.trim()))).toBe(true)
      await fireEvent.click(box)
    }
    // the popover's search finds them by name
    await fireEvent.input(within(panel).getByRole('searchbox', { name: 'Search looks' }), {
      target: { value: 'zoom rev' },
    })
    await waitFor(() =>
      expect(
        [...panel.querySelectorAll('[data-look]')].map((r) => r.getAttribute('data-look')),
      ).toEqual(['fly-through-reveal']),
    )
  }, 60_000)
  it(
    "cards show names in the reader's language from the catalogue's names files",
    { timeout: 60_000 },
    async () => {
      const { setLang } = await import('../../artboard/src/i18n')
      // read, not imported: the type check runs without the template data
      const namesIn = (lang: string): Record<string, string> =>
        JSON.parse(readFileSync(join(import.meta.dirname, `catalog/poster.${lang}.json`), 'utf8'))
      const names = { ja: namesIn('ja'), 'zh-TW': namesIn('zh-TW') }
      // every card with a name in that language shows it (a design written in Japanese
      // has no Japanese name: it keeps its own). The card's text is the template id, which
      // is also the key of the names file. A names file is a lazy module whose first
      // import is transformed on demand, so it can arrive long after the default 1 s
      // waitFor on a busy machine: wait as long as the other lazy loads here do
      const showsNames = (table: Record<string, string>) => {
        const named = cards().filter((card) => table[card.textContent!.trim()])
        expect(named.length).toBeGreaterThan(0)
        for (const card of named)
          expect(card.getAttribute('data-name')).toBe(table[card.textContent!.trim()])
      }
      try {
        await renderGallery('poster')
        await setLang('ja')
        await waitFor(() => showsNames(names.ja), { timeout: 20_000 })
        // a language switch fetches that language's names for the categories loaded
        await setLang('zh-TW')
        await waitFor(() => showsNames(names['zh-TW']), { timeout: 20_000 })
      } finally {
        await setLang('en')
      }
    },
  )
})
