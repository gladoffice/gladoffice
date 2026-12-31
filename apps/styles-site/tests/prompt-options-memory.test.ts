// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/styles-site.md, Prompt: remembered options
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { stylePrompt } from '@gladoffice/stylepick/prompt'
import { promptData } from '@gladoffice/stylepick/tools/prompts/data'
import StylePromptBox from '../src/components/StylePromptBox.svelte'
import fr from '../src/i18n/fr'
import { pick } from './select-helpers'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

async function box(wait?: Promise<void>) {
  const data = promptData('memphis', 'fr')
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      await wait
      return new Response(JSON.stringify({ memphis: data }))
    }),
  )
  const text = await stylePrompt({ memphis: data }, 'memphis', {
    lang: 'fr',
    purpose: 'user',
    examples: [],
    fonts: { source: 'gladoffice', base: 'https://font0.gladoffice.com/' },
  })
  return render(StylePromptBox, {
    lang: 'fr',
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
  } as never)
}

it('the prompt box opens with the options chosen last time', async () => {
  const first = await box()
  const kind = first.container.querySelector('.prompt-kind') as HTMLButtonElement
  const fonts = first.container.querySelector('.prompt-fonts') as HTMLButtonElement
  const [links, short] = [
    ...first.container.querySelectorAll('.prompt-links input'),
  ] as HTMLInputElement[]
  await pick(kind, 'deck')
  await pick(fonts, 'google')
  await fireEvent.click(links!)
  await fireEvent.click(short!)
  await waitFor(() =>
    expect(localStorage.getItem('gladoffice.styles.promptOptions')).toContain('deck'),
  )
  cleanup()

  const second = await box()
  await waitFor(() =>
    expect((second.container.querySelector('.prompt-kind') as HTMLButtonElement).value).toBe(
      'deck',
    ),
  )
  expect((second.container.querySelector('.prompt-fonts') as HTMLButtonElement).value).toBe(
    'google',
  )
  const [links2, short2] = [
    ...second.container.querySelectorAll('.prompt-links input'),
  ] as HTMLInputElement[]
  expect(links2!.checked).toBe(false)
  expect(short2!.checked).toBe(true)
  // unknown stored values are ignored
  cleanup()
  localStorage.setItem('gladoffice.styles.promptOptions', '{"kind":"rocket","lang":"xx"}')
  const third = await box()
  expect((third.container.querySelector('.prompt-kind') as HTMLButtonElement).value).toBe('any')
})

it('an edit typed while the remembered options load stays', async () => {
  localStorage.setItem('gladoffice.styles.promptOptions', '{"kind":"deck"}')
  let arrive = () => {}
  const { container } = await box(new Promise((resolve) => (arrive = resolve)))
  const area = container.querySelector<HTMLTextAreaElement>('.prompt-text')!
  await fireEvent.input(area, { target: { value: 'My own words.' } })
  arrive()
  await waitFor(() =>
    expect(container.querySelector<HTMLElement>('.prompt-tools')!.hidden).toBe(false),
  )
  expect(area.value).toBe('My own words.')
  // Restore gives the prompt of the remembered options
  await fireEvent.click(container.querySelector<HTMLButtonElement>('.prompt-restore')!)
  expect(area.value.length).toBeGreaterThan(200)
})
