// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { promptData } from '../../../packages/stylepick/tools/prompts/data'
import StylePromptBox from '../src/components/StylePromptBox.svelte'
import ru from '../src/i18n/ru'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('the English prompt note follows the selected prompt language', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ woodcut: promptData('woodcut', 'fr') }))),
  )
  render(StylePromptBox, {
    lang: 'ru',
    id: 'woodcut',
    text: 'English initial prompt',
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
    langNames: {
      en: 'English',
      fr: 'Français',
      zh: '简体中文',
      es: 'Español',
      ja: '日本語',
      ko: '한국어',
    },
    strings: {
      copy: 'Copy',
      copied: ru.promptCopied,
      selected: ru.promptSelected,
      restore: ru.promptRestore,
      language: ru.promptLanguage,
      madeFor: ru.promptMadeFor,
      any: ru.promptAny,
      examples: ru.promptExamples,
      fonts: ru.promptFonts,
      englishNote: ru.promptEnglishNote,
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
  expect(screen.getByText(ru.promptEnglishNote)).toBeTruthy()
  expect(screen.getByRole('textbox').getAttribute('dir')).toBe('ltr')
  await fireEvent.change(screen.getByRole('combobox', { name: ru.promptLanguage }), {
    target: { value: 'fr' },
  })
  await waitFor(() => expect(screen.queryByText(ru.promptEnglishNote)).toBeNull())
  await waitFor(() =>
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).not.toBe(
      'English initial prompt',
    ),
  )
  expect(screen.getByRole('textbox').getAttribute('lang')).toBe('fr')
})
