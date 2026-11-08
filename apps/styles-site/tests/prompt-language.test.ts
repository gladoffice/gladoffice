// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { promptData } from '../../../packages/stylepick/tools/prompts/data'
import StylePromptBox from '../src/components/StylePromptBox.svelte'
import ru from '../src/i18n/ru'
import { SITE_LANGS } from '../src/lib/types'
import { buildPrompts } from '../src/lib/build-data'
import { stylePrompt, withGuide } from '../../../packages/stylepick/src/prompt'
import { promptGuide } from '../src/lib/prompt-guide'
import { briefBucket } from '../../../packages/stylepick/src/picker/brief'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('the prompt language select lists all 21 languages and shares data buckets', async () => {
  const fetch = vi.fn(
    async () => new Response(JSON.stringify({ woodcut: promptData('woodcut', 'en') })),
  )
  vi.stubGlobal('fetch', fetch)
  const prompts = await buildPrompts(['woodcut'])
  const names = Object.fromEntries(
    SITE_LANGS.map((lang) => [lang, new Intl.DisplayNames([lang], { type: 'language' }).of(lang)!]),
  )
  render(StylePromptBox, {
    lang: 'de',
    id: 'woodcut',
    text: prompts.de.woodcut!,
    base: '/styles/prompt/',
    examples: {
      any: [],
      deck: [],
      site: [],
      poster: [],
      doc: [],
      social: [],
      card: [],
      picture: [],
    },
    fontBase: 'https://font0.gladoffice.com/',
    langNames: names,
    strings: {
      copy: 'Copy',
      copied: ru.promptCopied,
      selected: ru.promptSelected,
      restore: ru.promptRestore,
      language: ru.promptLanguage,
      madeFor: ru.promptMadeFor,
      any: ru.promptAny,
      examples: ru.promptExamples,
      shortGuide: ru.promptShortGuide,
      fonts: ru.promptFonts,
      fontSources: {
        gladoffice: ru.promptFontsGladoffice,
        google: ru.promptFontsGoogle,
        download: ru.promptFontsDownload,
      },
      kinds: {
        deck: ru.promptKindDeck,
        site: ru.promptKindSite,
        poster: ru.promptKindPoster,
        doc: ru.promptKindDoc,
        social: ru.promptKindSocial,
        card: ru.promptKindCard,
        picture: ru.promptKindPicture,
      },
    },
  })
  const select = screen.getByRole('combobox', { name: ru.promptLanguage }) as HTMLSelectElement
  const area = screen.getByRole('textbox') as HTMLTextAreaElement
  expect([...select.options].map((o) => o.value)).toEqual(SITE_LANGS)
  expect([...select.options].map((o) => o.textContent)).toEqual(
    SITE_LANGS.map((lang) => names[lang]),
  )
  expect(select.value).toBe('de')
  // the page's own prompt, with the full design guide once the box runs
  const guide = await promptGuide(false)
  await waitFor(() => expect(area.value).toBe(withGuide(prompts.de.woodcut!, guide)))
  expect(area.getAttribute('lang')).toBe('de')
  for (const lang of ['ru', 'ar', 'zh-TW', 'en']) {
    await fireEvent.change(select, { target: { value: lang } })
    const expected = await stylePrompt({ woodcut: promptData('woodcut', 'en') }, 'woodcut', {
      lang,
      purpose: 'user',
      fonts: { source: 'gladoffice', base: 'https://font0.gladoffice.com/' },
      guide,
    })
    await waitFor(() => expect(area.value).toBe(expected))
    expect(area.getAttribute('lang')).toBe(lang)
    expect(area.value).not.toContain("Answer in the user's language.")
  }
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch).toHaveBeenCalledWith(
    `/styles/prompt/en/${String(briefBucket('woodcut')).padStart(2, '0')}.json`,
  )
})
