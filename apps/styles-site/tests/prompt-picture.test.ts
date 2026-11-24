// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { stylePrompt } from '@gladoffice/stylepick/prompt'
import { promptData } from '@gladoffice/stylepick/tools/prompts/data'
import StylePromptBox from '../src/components/StylePromptBox.svelte'
import en from '../src/i18n/en'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('Image comes before DESIGN.md and hides page controls while composing, copying and restoring an image prompt', async () => {
  const data = promptData('memphis', 'en')
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ memphis: data }))),
  )
  const writeText = vi.fn(async () => {})
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  const { container } = render(StylePromptBox, {
    lang: 'en',
    id: 'memphis',
    text: 'Initial page prompt',
    base: '/styles/prompt/',
    examples: {
      any: [{ kind: 'page', url: 'https://example.test/style' }],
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
    langNames: { en: 'English', fr: 'Français' },
    strings: {
      copy: 'Copy',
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
  const kind = container.querySelector<HTMLSelectElement>('.prompt-kind')!
  expect([...kind.options].map((option) => option.value)).toEqual([
    'any',
    'deck',
    'site',
    'poster',
    'doc',
    'social',
    'card',
    'video',
    'picture',
    'designmd',
  ])
  expect(kind.options[kind.options.length - 2]!.textContent).toBe('Image')
  // the controls appear once the page's prompt carries its guide
  expect(
    await screen.findByRole('combobox', { name: en.promptFonts }, { timeout: 10_000 }),
  ).toBeTruthy()
  await fireEvent.change(kind, { target: { value: 'picture' } })
  const area = screen.getByRole('textbox') as HTMLTextAreaElement
  const picture = await stylePrompt({ memphis: data }, 'memphis', {
    lang: 'en',
    purpose: 'user',
    kind: 'picture',
  })
  await waitFor(() => expect(area.value).toBe(picture))
  expect(screen.queryByRole('combobox', { name: en.promptFonts })).toBeNull()
  expect(screen.queryByRole('checkbox', { name: en.promptExamples })).toBeNull()
  expect(screen.getByRole('combobox', { name: en.promptLanguage })).toBeTruthy()
  expect(area.value.split('[subject]')).toHaveLength(2)
  expect(area.value).not.toMatch(/Fonts|https?:/)
  await fireEvent.input(area, { target: { value: `${picture} Edited subject.` } })
  await fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
  expect(writeText).toHaveBeenLastCalledWith(`${picture} Edited subject.`)
  await fireEvent.click(screen.getByRole('button', { name: en.promptRestore }))
  expect(area.value).toBe(picture)
  await fireEvent.change(kind, { target: { value: 'any' } })
  await waitFor(() => expect(area.value).toContain('https://example.test/style'))
  expect(screen.getByRole('combobox', { name: en.promptFonts })).toBeTruthy()
  expect(screen.getByRole('checkbox', { name: en.promptExamples })).toBeTruthy()
  expect(area.value).toContain('## Fonts')
})
