// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/styles-site.md, Prompt: the full design guide by default, the "Short design guide
// (English)" option
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { afterEach, expect, it, vi } from 'vitest'
// TODO(arch): use @gladoffice/artboard exports after the Tailwind merge (check-imports)
import { DESIGN_GUIDE } from '../../../packages/artboard/src/agent/design-guide'
import { DESIGN_RULES } from '../../../packages/artboard/src/agent/design-rules'
import { stylePrompt } from '@gladoffice/stylepick/prompt'
import { PROMPT_FR } from '@gladoffice/stylepick/prompt/strings-fr'
import { promptData } from '@gladoffice/stylepick/tools/prompts/data'
import StylePromptBox from '../src/components/StylePromptBox.svelte'
import frGuide from '../src/guides/fr.json'
import fr from '../src/i18n/fr'
import { promptGuide, REVIEW_REQUEST } from '../src/lib/prompt-guide'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('the prompt ends with the full design guide, or with the design rules when the short guide is checked', async () => {
  const data = promptData('memphis', 'fr')
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ memphis: data }))),
  )
  const options = {
    lang: 'fr',
    purpose: 'user' as const,
    examples: [],
    fonts: { source: 'gladoffice' as const, base: 'https://font0.gladoffice.com/' },
  }
  const { container } = render(StylePromptBox, {
    lang: 'fr',
    id: 'memphis',
    // the page's own text, as built: no guide until the box runs
    text: await stylePrompt({ memphis: data }, 'memphis', options),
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
    langNames: { fr: 'Français', en: 'English' },
    strings: {
      copy: 'Copy',
      copied: fr.promptCopied,
      size: fr.promptSize,
      sizeNote: fr.promptSizeNote,
      selected: fr.promptSelected,
      restore: fr.promptRestore,
      download: fr.promptDownloadDesignMd,
      language: fr.promptLanguage,
      madeFor: fr.promptMadeFor,
      any: fr.promptAny,
      examples: fr.promptExamples,
      shortGuide: fr.promptShortGuide,
      fonts: fr.promptFonts,
      fontSources: {
        gladoffice: fr.promptFontsGladoffice,
        google: fr.promptFontsGoogle,
        download: fr.promptFontsDownload,
      },
      kinds: {
        deck: fr.promptKindDeck,
        site: fr.promptKindSite,
        poster: fr.promptKindPoster,
        doc: fr.promptKindDoc,
        social: fr.promptKindSocial,
        card: fr.promptKindCard,
        video: fr.promptKindVideo,
        designmd: fr.promptKindDesignMd,
        picture: fr.promptKindPicture,
      },
    },
  })
  const area = screen.getByRole('textbox') as HTMLTextAreaElement
  // by default the full guide, in the prompt's language where it is translated
  const frFull = await promptGuide(false, 'fr')
  const full = await stylePrompt({ memphis: data }, 'memphis', { ...options, guide: frFull })
  await waitFor(() => expect(area.value).toBe(full))
  expect(area.value.endsWith(`${frFull.text}\n`)).toBe(true)
  // English only while the French guide is missing or stale (taken out of its file)
  expect(area.value.includes(DESIGN_GUIDE.trim().slice(0, 80))).toBe(!('guide' in frGuide))
  // a language without its translation gets the English guide under the English heading
  expect((await promptGuide(false, 'xx')).text).toBe(`${DESIGN_GUIDE.trim()}\n\n${REVIEW_REQUEST}`)
  expect(area.value).toContain(`## ${PROMPT_FR.look}`)
  const box = screen.getByRole('checkbox', { name: fr.promptShortGuide }) as HTMLInputElement
  expect(box.checked).toBe(false)
  // checked: the short rules instead, without their pointer to a guide the prompt does not carry
  await fireEvent.click(box)
  const frShort = await promptGuide(true, 'fr')
  const short = await stylePrompt({ memphis: data }, 'memphis', { ...options, guide: frShort })
  await waitFor(() => expect(area.value).toBe(short))
  expect(area.value.endsWith(`${frShort.text}\n`)).toBe(true)
  expect(area.value).not.toContain(DESIGN_RULES.split('\n')[0])
  expect(area.value).not.toContain('## Design guide')
  await fireEvent.click(box)
  await waitFor(() => expect(area.value).toBe(full))
  // hidden for the picture kind, like the other page options
  const kind = container.querySelector<HTMLSelectElement>('.prompt-kind')!
  await fireEvent.change(kind, { target: { value: 'picture' } })
  expect(screen.queryByRole('checkbox', { name: fr.promptShortGuide })).toBeNull()
})

it('either guide ends with the request to render, review and fix', async () => {
  // docs/spec/styles-site.md, Prompt; owner decision, 2026-11-09
  for (const short of [false, true]) {
    const { text } = await promptGuide(short)
    expect(text.endsWith(`\n\n${REVIEW_REQUEST}`)).toBe(true)
  }
  for (const part of ['render', 'review', 'Review line', 'fixed version'])
    expect(REVIEW_REQUEST).toContain(part)
})
