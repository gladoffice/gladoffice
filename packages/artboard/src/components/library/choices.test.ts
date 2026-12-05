// SPDX-License-Identifier: Apache-2.0
// The choices on the template preview page in an editor (docs/spec/template-semantics.md,
// The choice).
import { expect, it } from 'vitest'
import type { ArtboardDocument, DocKind, Template } from '../../types'
import { createDocument, createPage, createText } from '../../utils/factory'
import { templateChoices } from './choices'

const template = (category: string, width = 1920, height = 1080): Template => ({
  id: category,
  name: category,
  category,
  tags: [],
  width,
  height,
  palette: [],
  pages: [{ ...createPage(), elements: [createText({ role: 'title', text: 'Sample' })] }],
})

const doc = (kind: DocKind, texts: string[][], width = 1920, height = 1080): ArtboardDocument => {
  const made = { ...createDocument({ width, height }), kind }
  made.pages = texts.map((page) => ({
    ...createPage(),
    elements: page.map((text) => createText({ text, placeholder: 'title' })),
  }))
  return made
}
const ids = (list: { id: string }[]) => list.map((c) => c.id)

it('a deck with content sees the five choices on the preview page', () => {
  const choices = templateChoices(doc('deck', [['My title']]), template('presentation'), true)
  expect(ids(choices)).toEqual(['keep', 'keep-page', 'add', 'design', 'new'])
  expect(choices.map((c) => c.label)).toEqual([
    'Apply to every slide',
    'Apply to this slide',
    'Add as new pages',
    'Use the template’s sample content',
    'New file',
  ])
  expect(choices[0]).toMatchObject({ primary: true, hint: { text: 'Keeps your content' } })
  expect(choices[1]!.hint).toEqual({ text: 'Keeps your content' })
  expect(choices[3]).toMatchObject({ danger: true, hint: { text: 'Replaces every slide' } })
  // without a host that opens new documents, no New file
  expect(ids(templateChoices(doc('deck', [['A']]), template('presentation'), false))).toEqual([
    'keep',
    'keep-page',
    'add',
    'design',
  ])
})

it('a design with content sees its choices and a video its two', () => {
  const poster = template('poster', 1080, 1350)
  expect(ids(templateChoices(doc('design', [['Jazz']], 1080, 1350), poster, true))).toEqual([
    'keep-page',
    'page',
    'add',
    'design',
    'new',
  ])
  const two = templateChoices(doc('design', [['Jazz'], ['More']], 1080, 1350), poster, false)
  expect(ids(two)).toEqual(['keep', 'keep-page', 'page', 'add', 'design'])
  expect(two[0]).toMatchObject({ label: 'Apply to every page', primary: true })
  // a template of another kind: its pages or the whole design
  expect(
    ids(templateChoices(doc('design', [['Jazz']], 1080, 1350), template('website'), false)),
  ).toEqual(['page', 'add', 'design'])
  // another size: the sample pages are laid out to fit, the whole design changes size
  const resized = templateChoices(doc('design', [['Jazz']], 1080, 1080), poster, false)
  expect(resized.find((c) => c.id === 'add')!.hint).toEqual({
    text: 'Laid out to fit your current size',
  })
  expect(resized.find((c) => c.id === 'design')!.hint).toEqual({
    text: 'Changes the size to {width} × {height} px',
    params: { width: 1080, height: 1350 },
  })
  // a video takes a template whole or opens it apart (docs/spec/video.md, 1)
  const video = templateChoices(doc('video', [['My reel']]), template('video'), true)
  expect(ids(video)).toEqual(['design', 'new'])
  expect(video[0]!.primary).toBeFalsy()
})

it('the destructive choice is never the default, in every kind', () => {
  const cases: [DocKind, string, string][] = [
    ['design', 'poster', 'Replace the whole design'],
    ['design', 'website', 'Replace the whole design'],
    ['site', 'website', 'Replace the whole design'],
    ['app', 'mobile-app', 'Replace the whole design'],
    ['deck', 'presentation', 'Use the template’s sample content'],
    ['video', 'video', 'Replace the whole design'],
  ]
  for (const [kind, category, label] of cases) {
    const choices = templateChoices(doc(kind, [['My title']]), template(category), true)
    const danger = choices.filter((c) => c.danger)
    expect(
      danger.map((c) => c.label),
      `${kind} ${category}`,
    ).toEqual([label])
    expect(danger[0]!.primary).toBeFalsy()
  }
})

it('an empty document keeps Use this template, which takes the template whole', () => {
  // nothing on the page, or a deck of empty placeholders under a presentation template
  expect(templateChoices(doc('design', [[]]), template('poster'), true)).toEqual([])
  expect(templateChoices(doc('deck', [['', '']]), template('presentation'), true)).toEqual([])
})
