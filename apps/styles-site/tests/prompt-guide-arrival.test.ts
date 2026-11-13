// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/styles-site.md, Prompt, Design guide: the controls wait for the prompt with its guide
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { stylePrompt, withGuide } from '../../../packages/stylepick/src/prompt'
import { promptData } from '../../../packages/stylepick/tools/prompts/data'
import StylePromptBox from '../src/components/StylePromptBox.svelte'
import en from '../src/i18n/en'

// the guide arrives only when the test lets it
const gate = vi.hoisted(() => {
  let open = () => {}
  const opened = new Promise<void>((resolve) => (open = resolve))
  return { opened, open: () => open() }
})
vi.mock('../src/lib/prompt-guide', async (actual) => {
  const real = await actual<typeof import('../src/lib/prompt-guide')>()
  return {
    ...real,
    promptGuide: async (short: boolean, lang?: string) => {
      await gate.opened
      return real.promptGuide(short, lang)
    },
  }
})
const { promptGuide } =
  await vi.importActual<typeof import('../src/lib/prompt-guide')>('../src/lib/prompt-guide')

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('Copy appears only once the prompt carries the guide, and an earlier edit is kept', async () => {
  const data = promptData('memphis', 'en')
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ memphis: data }))),
  )
  // the page's own text, as built: no guide until the box runs
  const text = await stylePrompt({ memphis: data }, 'memphis', {
    lang: 'en',
    purpose: 'user',
    examples: [],
    fonts: { source: 'gladoffice', base: 'https://font0.gladoffice.com/' },
  })
  const { container } = render(StylePromptBox, {
    lang: 'en',
    id: 'memphis',
    text,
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
  // mounted, the guide still on its way: no Copy for the half prompt
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(area.value).toBe(text)
  expect(tools.hidden).toBe(true)
  // the reader types meanwhile; the guide's arrival keeps the edit
  await fireEvent.input(area, { target: { value: `${text}\nMy own line.` } })
  gate.open()
  await waitFor(() => expect(tools.hidden).toBe(false))
  expect(area.value).toBe(`${text}\nMy own line.`)
  // Restore puts back the prompt with the guide
  const full = withGuide(text, await promptGuide(false, 'en'))
  await fireEvent.click(container.querySelector<HTMLButtonElement>('.prompt-restore')!)
  expect(area.value).toBe(full)
  expect(container.querySelector('.prompt-restore')).toBeNull()
})
