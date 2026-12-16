// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { promptData } from '@gladoffice/stylepick/tools/prompts/data'
import StylePromptBox from '../src/components/StylePromptBox.svelte'
import ru from '../src/i18n/ru'
import { SITE_LANGS } from '../src/lib/types'
import { entries, pick } from './select-helpers'
import { buildPrompts } from '../src/lib/build-data'
import { stylePrompt, withGuide } from '@gladoffice/stylepick/prompt'
import { promptGuide } from '../src/lib/prompt-guide'
import { briefBucket } from '@gladoffice/stylepick/picker/brief'
import type { DataLang } from '@gladoffice/stylepick/core/i18n'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("the prompt language select lists all 21 languages and fetches each one's data bucket", async () => {
  // each language's bucket holds that language's data
  // Korean's bucket fails once, as a server error does
  let koFails = true
  const fetch = vi.fn(async (url: string) => {
    const lang = /\/prompt\/([^/]+)\//.exec(url)![1] as DataLang | 'zh-TW'
    if (lang === 'ko' && koFails) {
      koFails = false
      return new Response('', { status: 503 })
    }
    return new Response(JSON.stringify({ woodcut: promptData('woodcut', lang) }))
  })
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
      video: [],
      designmd: [],
      picture: [],
    },
    fontBase: 'https://font0.gladoffice.com/',
    langNames: names,
    strings: {
      copy: 'Copy',
      copied: ru.promptCopied,
      size: ru.promptSize,
      sizeNote: ru.promptSizeNote,
      selected: ru.promptSelected,
      restore: ru.promptRestore,
      download: ru.promptDownloadDesignMd,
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
        video: ru.promptKindVideo,
        designmd: ru.promptKindDesignMd,
        picture: ru.promptKindPicture,
      },
    },
  })
  // the controls appear once the page's prompt carries its guide
  const select = (await screen.findByRole(
    'combobox',
    {
      name: ru.promptLanguage,
    },
    { timeout: 10_000 },
  )) as HTMLButtonElement
  const area = screen.getByRole('textbox') as HTMLTextAreaElement
  const rows = await entries(select)
  expect(rows.map((o) => o.value)).toEqual(SITE_LANGS)
  expect(rows.map((o) => o.label)).toEqual(SITE_LANGS.map((lang) => names[lang]))
  // each language is named in its own words, and marked so for a screen reader
  expect(rows.map((o) => o.lang)).toEqual(SITE_LANGS)
  expect(select.value).toBe('de')
  // the page's own prompt, with the full design guide once the box runs
  const guide = await promptGuide(false, 'de')
  await waitFor(() => expect(area.value).toBe(withGuide(prompts.de.woodcut!, guide)))
  expect(area.getAttribute('lang')).toBe('de')
  for (const lang of ['ru', 'ar', 'zh-TW', 'en'] as const) {
    await pick(select, lang)
    const expected = await stylePrompt({ woodcut: promptData('woodcut', lang) }, 'woodcut', {
      lang,
      purpose: 'user',
      fonts: { source: 'gladoffice', base: 'https://font0.gladoffice.com/' },
      guide: await promptGuide(false, lang),
    })
    await waitFor(() => expect(area.value).toBe(expected))
    expect(area.getAttribute('lang')).toBe(lang)
    expect(area.value).not.toContain("Answer in the user's language.")
  }
  // a failed bucket is asked for again when its language is chosen again
  await pick(select, 'ko')
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(5))
  await pick(select, 'ru')
  await pick(select, 'ko')
  const korean = await stylePrompt({ woodcut: promptData('woodcut', 'ko') }, 'woodcut', {
    lang: 'ko',
    purpose: 'user',
    fonts: { source: 'gladoffice', base: 'https://font0.gladoffice.com/' },
    guide: await promptGuide(false, 'ko'),
  })
  await waitFor(() => expect(area.value).toBe(korean))
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(
    ['ru', 'ar', 'zh-TW', 'en', 'ko', 'ko'].map(
      (lang) => `/styles/prompt/${lang}/${String(briefBucket('woodcut')).padStart(2, '0')}.json`,
    ),
  )
})
