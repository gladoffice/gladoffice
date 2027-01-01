// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Real catalogue data and the visitor's search in the added site languages.
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { LANGS } from '@gladoffice/i18n'
import { shareCards, cardHtml } from '../scripts/share.mjs'
import Search from '../src/components/Search.svelte'
import { buildSiteData } from '../src/lib/build-data'
import { entryOf } from '../src/lib/search-core'
import { listCard, styleCard } from '../src/lib/share.mjs'
import { stringsFor } from '../src/lib/strings'
import { templateName } from '../src/lib/template-groups'
import type { SiteData, SiteLang } from '../src/lib/types'
import { pagePath } from '../src/lib/urls'

const ADDED = ['ru', 'ar', 'hi', 'id', 'vi', 'th', 'nl', 'pl', 'cs', 'ms', 'he'] as const
let data: SiteData
beforeAll(async () => {
  data = await buildSiteData()
}, 300_000)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('the generated data has localized style names, descriptions, facets and occasions in all 21 languages', () => {
  const woodcut = data.styles.find((s) => s.id === 'woodcut')!
  expect(data.today.occasions.map((o) => o.id)).toEqual(
    expect.arrayContaining([
      'tet',
      'seollal',
      'juneteenth',
      'cinco-de-mayo',
      'bastille-day',
      'onam',
      'yalda',
    ]),
  )
  for (const lang of LANGS) {
    expect(woodcut.names[lang], lang).toBeTruthy()
    expect(woodcut.description[lang], lang).toBeTruthy()
    expect(woodcut.subcategory[lang], lang).toBeTruthy()
    expect(woodcut.uses[lang]?.length, lang).toBeGreaterThan(0)
    expect(data.browse[lang]?.families.length, lang).toBeGreaterThan(0)
    expect(data.pickerLabels[lang]?.['Copy prompt'], lang).toBeTruthy()
    expect(data.categoryLabels[lang]?.website, lang).toBeTruthy()
    expect(
      data.today.occasions.every((o) => !!o.names[lang]),
      lang,
    ).toBe(true)
    if (lang !== 'en') expect(woodcut.names[lang], lang).not.toBe(woodcut.names.en)
  }
  const translated = Object.values(data.templates).find((t) => t.names.fr && !t.names.ru)!
  expect(translated).toBeDefined()
  expect(templateName(translated, 'fr')).toBe(translated.names.fr)
  expect(templateName(translated, 'ru')).toBe(translated.name)
})

it('searching in each added language finds a localized style and its page', async () => {
  for (const lang of ADDED) {
    const s = stringsFor(lang)
    const entries = data.styles.map((st) =>
      entryOf(st.id, st.names[lang], st.aliases[lang], [st.names.en]),
    )
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (url: string) =>
          new Response(JSON.stringify(url.includes('/synonyms-') ? {} : entries)),
      ),
    )
    render(Search, {
      lang,
      home: pagePath(lang),
      index: `/styles/search-${lang}.json`,
      synonyms: `/styles/synonyms-${lang}.json`,
      strings: {
        label: s.searchLabel,
        placeholder: s.searchPlaceholder,
        none: s.searchNoResults,
        one: s.searchResults_one,
        other: s.searchResults_other,
      },
    })
    const woodcut = data.styles.find((st) => st.id === 'woodcut')!
    await fireEvent.input(screen.getByRole('combobox', { name: s.searchLabel }), {
      target: { value: woodcut.names[lang] },
    })
    const links = await screen.findAllByRole('option')
    const link = links.find((a) => a.getAttribute('href') === pagePath(lang, 'woodcut'))
    expect(link?.textContent, lang).toContain(woodcut.names[lang])
    cleanup()
  }
})

it('a share card has no text and is the same file in every language', async () => {
  const woodcut = data.styles.find((st) => st.id === 'woodcut')!
  for (const card of [styleCard(woodcut), listCard(data.styles)]) {
    const json = JSON.stringify(card)
    for (const lang of LANGS) expect(json, lang).not.toContain(woodcut.names[lang as SiteLang])
    const doc = new DOMParser().parseFromString(cardHtml(card), 'text/html')
    expect(doc.body.textContent?.trim()).toBe('')
    expect(doc.querySelector('.gladoffice-logo')).not.toBeNull()
    expect(cardHtml(card)).not.toContain('@font-face')
  }
})

it('there is one share card per page, not per page and language', async () => {
  const cards = await shareCards(data)
  const families = data.browse.en!.families.length
  const subs = new Set(data.styles.map((st) => st.category)).size
  expect(cards.size).toBeGreaterThanOrEqual(data.styles.length)
  expect(cards.size).toBeLessThanOrEqual(data.styles.length + families + subs + 2)
})
