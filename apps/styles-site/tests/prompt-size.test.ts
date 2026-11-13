// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/styles-site.md, Prompt, Size: the prompt box's size and token estimate
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { promptData } from '../../../packages/stylepick/tools/prompts/data'
import StylePromptBox from '../src/components/StylePromptBox.svelte'
import en from '../src/i18n/en'
import { estimateTokens, promptSizeLabel, utf8Bytes } from '../src/lib/prompt-size'
// prose from the design guide in each script, and the palette and fonts of a prompt, with the
// tokens o200k_base counts for each (measured offline; no tokenizer is a dependency)
import samples from './fixtures/prompt-size-samples.json'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('estimates tokens per script within the calibrated range', () => {
  const scripts = Object.keys(samples)
  // Latin with and without accents, Cyrillic, Arabic, Hebrew, Devanagari, Thai, Han, kana, Hangul
  expect(scripts).toEqual(
    expect.arrayContaining([
      'en',
      'fr',
      'pl',
      'vi',
      'ru',
      'ar',
      'he',
      'hi',
      'th',
      'zh',
      'ja',
      'ko',
    ]),
  )
  for (const [lang, { text, o200k }] of Object.entries(samples)) {
    const estimate = estimateTokens(text, lang === 'symbols' ? 'en' : lang)
    expect(Math.abs(estimate / o200k - 1), `${lang}: ${estimate} for ${o200k}`).toBeLessThan(0.12)
  }
  // digits go a token per three; whitespace alone is free; one script's runs add up
  expect(estimateTokens('1234567')).toBe(3)
  expect(estimateTokens('')).toBe(0)
  expect(estimateTokens('   ')).toBe(0)
  expect(estimateTokens('设计'.repeat(100))).toBeGreaterThan(estimateTokens('design'.repeat(100)))
})

it("formats the size and the tokens in the page's language", () => {
  const text = 'word '.repeat(3000) // 15,000 bytes
  expect(promptSizeLabel(text, 'en', 'en', en.promptSize)).toBe('14.6 KB · ≈ 3,200 tokens')
  expect(promptSizeLabel(text, 'en', 'de', en.promptSize)).toBe('14,6 KB · ≈ 3.200 tokens')
  // exact below 100, to the nearest 10 below 1,000
  expect(promptSizeLabel('Hello, world.', 'en', 'en', en.promptSize)).toBe('0.0 KB · ≈ 4 tokens')
  expect(promptSizeLabel('word '.repeat(300), 'en', 'en', en.promptSize)).toBe(
    '1.5 KB · ≈ 320 tokens',
  )
  // UTF-8 bytes: 1 for ASCII, 2 for é, 3 for Han, 4 for an emoji; a lone surrogate as U+FFFD
  for (const sample of ['a', 'é', '中', '😀', 'a😀é中', '\ud83d', '\ud83dx', '\ude00']) {
    expect(utf8Bytes(sample), JSON.stringify(sample)).toBe(new TextEncoder().encode(sample).length)
  }
})

it('the count follows the text as it is edited', async () => {
  const data = promptData('memphis', 'en')
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ memphis: data }))),
  )
  const none = { any: [], deck: [], site: [], poster: [], doc: [], social: [], card: [], video: [] }
  const { container } = render(StylePromptBox, {
    lang: 'en',
    id: 'memphis',
    text: '# Memphis\n\nDesign in the Memphis style.',
    base: '/styles/prompt/',
    examples: { ...none, designmd: [], picture: [] },
    fontBase: 'https://font0.gladoffice.com/',
    langNames: { en: 'English' },
    strings: {
      copy: 'Copy prompt',
      copied: en.promptCopied,
      size: en.promptSize,
      sizeNote: en.promptSizeNote,
      selected: en.promptSelected,
      restore: en.promptRestore,
      download: en.promptDownloadDesignMd,
      language: en.promptLanguage,
      madeFor: en.promptMadeFor,
      any: en.promptAny,
      examples: en.promptExamples,
      shortGuide: en.promptShortGuide,
      fonts: en.promptFonts,
      fontSources: {
        gladoffice: en.promptFontsGladoffice,
        google: en.promptFontsGoogle,
        download: en.promptFontsDownload,
      },
      kinds: {
        deck: en.promptKindDeck,
        site: en.promptKindSite,
        poster: en.promptKindPoster,
        doc: en.promptKindDoc,
        social: en.promptKindSocial,
        card: en.promptKindCard,
        video: en.promptKindVideo,
        designmd: en.promptKindDesignMd,
        picture: en.promptKindPicture,
      },
    },
  })
  const tools = container.querySelector<HTMLElement>('.prompt-tools')!
  const area = container.querySelector<HTMLTextAreaElement>('.prompt-text')!
  await waitFor(() => expect(tools.hidden).toBe(false))
  const size = container.querySelector<HTMLElement>('.prompt-size')!
  // the prompt with its guide, counted, with the note as its tooltip and description
  expect(area.value.length).toBeGreaterThan(10_000)
  await waitFor(() =>
    expect(size.textContent).toContain(promptSizeLabel(area.value, 'en', 'en', en.promptSize)),
  )
  expect(size.title).toBe(en.promptSizeNote)
  expect(size.textContent?.endsWith(` (${en.promptSizeNote})`)).toBe(true)
  // the reader's edits count at once
  await fireEvent.input(area, { target: { value: 'Short.' } })
  await waitFor(() =>
    expect(size.textContent).toContain(promptSizeLabel('Short.', 'en', 'en', en.promptSize)),
  )
  expect(size.textContent).toContain('0.0 KB · ≈ 2 tokens')
})
