// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Made for DESIGN.md (docs/spec/styles-site.md, Prompt; stylepick.md 8.1, DESIGN.md).
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { stylePrompt } from '@gladoffice/stylepick/prompt'
import { promptData } from '@gladoffice/stylepick/tools/prompts/data'
import StylePromptBox from '../src/components/StylePromptBox.svelte'
import en from '../src/i18n/en'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('Made for DESIGN.md shows Download DESIGN.md and the file matches the copied text', async () => {
  const data = promptData('risograph', 'en')
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ risograph: data }))),
  )
  const writeText = vi.fn(async (_text: string) => {})
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  const blobs: Blob[] = []
  const createObjectURL = vi.fn((blob: Blob) => {
    blobs.push(blob)
    return 'blob:design-md'
  })
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }))
  const clicks: HTMLAnchorElement[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicks.push(this)
  })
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
      video: [],
      designmd: [{ kind: 'page', url: 'https://example.test/style' }],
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
  // after Card, before Picture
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
  expect(en.promptKindDesignMd).toBe('DESIGN.md')
  expect(
    await screen.findByRole('combobox', { name: en.promptFonts }, { timeout: 10_000 }),
  ).toBeTruthy()
  // no download for other choices
  expect(screen.queryByRole('button', { name: en.promptDownloadDesignMd })).toBeNull()
  await fireEvent.change(kind, { target: { value: 'designmd' } })
  const area = screen.getByRole('textbox') as HTMLTextAreaElement
  await waitFor(() => expect(area.value).toContain('```css'))
  // made with a stand-in guide, cut before it: a guide also drops the check list's look-and-fix
  // line (stylepick.md 8.1, Final check)
  const guided = await stylePrompt({ risograph: data }, 'risograph', {
    lang: 'en',
    purpose: 'user',
    kind: 'designmd',
    examples: [{ kind: 'page', url: 'https://example.test/style' }],
    fonts: { source: 'gladoffice', base: 'https://font0.gladoffice.com/' },
    guide: { title: 'STAND-IN', text: 'x' },
  })
  const expected = guided.slice(0, guided.indexOf('## STAND-IN'))
  // the page options apply: font source, example links and the design guide
  expect(area.value.startsWith(expected.trimEnd())).toBe(true)
  expect(screen.getByRole('combobox', { name: en.promptFonts })).toBeTruthy()
  expect(screen.getByRole('checkbox', { name: en.promptExamples })).toBeTruthy()
  expect(screen.getByRole('checkbox', { name: en.promptShortGuide })).toBeTruthy()
  // an edit is part of both the copy and the file
  await fireEvent.input(area, { target: { value: `${area.value}\nEdited — ünïcode.` } })
  const download = screen.getByRole('button', { name: en.promptDownloadDesignMd })
  await fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
  await fireEvent.click(download)
  expect(clicks).toHaveLength(1)
  expect(clicks[0]!.download).toBe('DESIGN.md')
  expect(clicks[0]!.href).toBe('blob:design-md')
  expect(blobs).toHaveLength(1)
  expect(blobs[0]!.type).toBe('text/markdown;charset=utf-8')
  const copied = writeText.mock.calls.at(-1)![0]
  expect(copied).toContain('Edited — ünïcode.')
  const bytes = new Uint8Array(await blobs[0]!.arrayBuffer())
  expect(new TextDecoder('utf-8').decode(bytes)).toBe(copied)
  // back to another kind: the button goes
  await fireEvent.change(kind, { target: { value: 'site' } })
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: en.promptDownloadDesignMd })).toBeNull(),
  )
})
