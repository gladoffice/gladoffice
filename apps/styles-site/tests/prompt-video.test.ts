// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Made for Video (docs/spec/styles-site.md, Prompt; stylepick.md 8.1, Video).
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { stylePrompt } from '../../../packages/stylepick/src/prompt'
import { promptData } from '../../../packages/stylepick/tools/prompts/data'
import StylePromptBox from '../src/components/StylePromptBox.svelte'
import en from '../src/i18n/en'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('Made for Video composes the video prompt with the page controls', async () => {
  const data = promptData('risograph', 'en')
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ risograph: data }))),
  )
  const writeText = vi.fn(async (_text: string) => {})
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  const { container } = render(StylePromptBox, {
    lang: 'en',
    id: 'risograph',
    text: 'Initial page prompt',
    base: '/styles/prompt/',
    examples: {
      any: [],
      deck: [],
      site: [{ kind: 'page', url: 'https://example.test/style' }],
      poster: [],
      doc: [],
      social: [],
      card: [],
      video: [{ kind: 'preview', url: 'https://example.test/video' }],
      designmd: [],
      picture: [],
    },
    fontBase: 'https://font0.gladoffice.com/',
    langNames: { en: 'English' },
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
  expect(en.promptKindVideo).toBe('Video')
  expect(await screen.findByRole('combobox', { name: en.promptFonts })).toBeTruthy()
  await fireEvent.change(kind, { target: { value: 'video' } })
  const area = screen.getByRole('textbox') as HTMLTextAreaElement
  await waitFor(() => expect(area.value).toContain('## Motion'))
  const expected = await stylePrompt({ risograph: data }, 'risograph', {
    lang: 'en',
    purpose: 'user',
    kind: 'video',
    plan: true,
    examples: [{ kind: 'preview', url: 'https://example.test/video' }],
    fonts: { source: 'gladoffice', base: 'https://font0.gladoffice.com/' },
  })
  // the page options apply: font source, example links and the design guide
  expect(area.value.startsWith(expected.trimEnd())).toBe(true)
  expect(area.value).toContain('Make a video in the')
  expect(area.value).toContain('## Fonts')
  expect(screen.getByRole('checkbox', { name: en.promptExamples })).toBeTruthy()
  expect(screen.getByRole('checkbox', { name: en.promptShortGuide })).toBeTruthy()
  expect(screen.queryByRole('button', { name: en.promptDownloadDesignMd })).toBeNull()
  await fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
  expect(writeText.mock.calls.at(-1)![0]).toBe(area.value)
})
