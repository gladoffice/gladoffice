// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/styles-site.md, Prompt: the "Full design guide (English)" option
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { DESIGN_GUIDE } from '../../../packages/artboard/src/agent/design-guide'
import { stylePrompt } from '../../../packages/stylepick/src/prompt'
import { PROMPT_FR } from '../../../packages/stylepick/src/prompt/strings-fr'
import { promptData } from '../../../packages/stylepick/tools/prompts/data'
import StylePromptBox from '../src/components/StylePromptBox.svelte'
import fr from '../src/i18n/fr'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('the full design guide box puts the English guide in place of the translated one', async () => {
  const data = promptData('memphis', 'fr')
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ memphis: data }))),
  )
  const { container } = render(StylePromptBox, {
    lang: 'fr',
    id: 'memphis',
    text: 'Initial page prompt',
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
    langNames: { fr: 'Français', en: 'English' },
    strings: {
      copy: 'Copy',
      copied: fr.promptCopied,
      selected: fr.promptSelected,
      restore: fr.promptRestore,
      language: fr.promptLanguage,
      madeFor: fr.promptMadeFor,
      any: fr.promptAny,
      examples: fr.promptExamples,
      fullGuide: fr.promptFullGuide,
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
        picture: fr.promptKindPicture,
      },
    },
  })
  const area = screen.getByRole('textbox') as HTMLTextAreaElement
  const box = screen.getByRole('checkbox', { name: fr.promptFullGuide }) as HTMLInputElement
  expect(box.checked).toBe(false)
  await fireEvent.click(box)
  const options = {
    lang: 'fr',
    purpose: 'user' as const,
    examples: [],
    fonts: { source: 'gladoffice' as const, base: 'https://font0.gladoffice.com/' },
  }
  const full = await stylePrompt({ memphis: data }, 'memphis', {
    ...options,
    fullGuide: DESIGN_GUIDE,
  })
  await waitFor(() => expect(area.value).toBe(full))
  expect(area.value).toContain(`## Design guide\n\n${DESIGN_GUIDE.trim()}`)
  expect(area.value).not.toContain(`## ${PROMPT_FR.guide!.process}`)
  expect(area.value).toContain(`## ${PROMPT_FR.look}`)
  await fireEvent.click(box)
  const translated = await stylePrompt({ memphis: data }, 'memphis', options)
  await waitFor(() => expect(area.value).toBe(translated))
  expect(area.value).toContain(`## ${PROMPT_FR.guide!.process}`)
  // hidden for the picture kind, like the other page options
  const kind = container.querySelector<HTMLSelectElement>('.prompt-kind')!
  await fireEvent.change(kind, { target: { value: 'picture' } })
  expect(screen.queryByRole('checkbox', { name: fr.promptFullGuide })).toBeNull()
})
