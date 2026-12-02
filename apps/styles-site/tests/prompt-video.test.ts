// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Made for Video (docs/spec/styles-site.md, Prompt; stylepick.md 8.1, Video).
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import type { ComponentProps } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { stylePrompt } from '@gladoffice/stylepick/prompt'
import { VIDEO_MOTION_NEUTRAL } from '@gladoffice/artboard/agent/video-motion-guide'
import { DESIGN_GUIDE } from '@gladoffice/artboard/agent/design-guide'
import { REVIEW_REQUEST, videoGuides } from '../src/lib/prompt-guide'
import { promptData } from '@gladoffice/stylepick/tools/prompts/data'
import StylePromptBox from '../src/components/StylePromptBox.svelte'
import en from '../src/i18n/en'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const PROPS = {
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
} satisfies ComponentProps<typeof StylePromptBox>

it('Made for Video composes the video prompt with the page controls', async () => {
  const data = promptData('risograph', 'en')
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ risograph: data }))),
  )
  const writeText = vi.fn(async (_text: string) => {})
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  const { container } = render(StylePromptBox, PROPS)
  const kind = container.querySelector<HTMLSelectElement>('.prompt-kind')!
  expect(en.promptKindVideo).toBe('Video')
  expect(
    await screen.findByRole('combobox', { name: en.promptFonts }, { timeout: 10_000 }),
  ).toBeTruthy()
  await fireEvent.change(kind, { target: { value: 'video' } })
  const area = screen.getByRole('textbox') as HTMLTextAreaElement
  await waitFor(() => expect(area.value).toContain('## Motion'))
  // made with a stand-in guide, cut before it: a guide also drops the check list's look-and-fix
  // line (stylepick.md 8.1, Final check)
  const guided = await stylePrompt({ risograph: data }, 'risograph', {
    lang: 'en',
    purpose: 'user',
    kind: 'video',
    plan: true,
    examples: [{ kind: 'preview', url: 'https://example.test/video' }],
    fonts: { source: 'gladoffice', base: 'https://font0.gladoffice.com/' },
    guide: { title: 'STAND-IN', text: 'x' },
  })
  const expected = guided.slice(0, guided.indexOf('## STAND-IN'))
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

it('Made for Video ends with the design guide, then the motion guide and the review request', async () => {
  // owner decision, 2026-11-18: every video uses the latest motion guide
  const { guide, motion } = await videoGuides(false, 'xx')
  expect(guide).toEqual({ title: 'Design guide', text: DESIGN_GUIDE.trim() })
  expect(motion).toEqual({
    title: 'Video motion guide',
    text: `${VIDEO_MOTION_NEUTRAL.trim()}\n\n${REVIEW_REQUEST}`,
  })
  const data = promptData('risograph', 'en')
  const text = await stylePrompt({ risograph: data }, 'risograph', {
    lang: 'en',
    purpose: 'user',
    kind: 'video',
    guide,
    motion,
  })
  const at = (part: string) => text.indexOf(part)
  expect(at('## Design guide\n')).toBeGreaterThan(at('## Video\n'))
  expect(at('## Video motion guide\n')).toBeGreaterThan(at('## Design guide\n'))
  expect(text.trimEnd().endsWith(REVIEW_REQUEST)).toBe(true)
  expect(text.split(REVIEW_REQUEST)).toHaveLength(2)
  // the box gives the same ending
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ risograph: data }))),
  )
  const { container } = render(StylePromptBox, PROPS)
  const kind = container.querySelector<HTMLSelectElement>('.prompt-kind')!
  expect(
    await screen.findByRole('combobox', { name: en.promptFonts }, { timeout: 10_000 }),
  ).toBeTruthy()
  await fireEvent.change(kind, { target: { value: 'video' } })
  const area = screen.getByRole('textbox') as HTMLTextAreaElement
  await waitFor(() => expect(area.value).toContain('## Video motion guide\n'))
  expect(area.value.trimEnd().endsWith(REVIEW_REQUEST)).toBe(true)
  expect(area.value).toContain(VIDEO_MOTION_NEUTRAL.trim().slice(0, 200))
})
