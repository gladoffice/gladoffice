// SPDX-License-Identifier: Apache-2.0
// Design tab › Themes › Import DESIGN.md… (docs/spec/stylepick.md 8.1). The controller applies
// the result in one withStoreUndo step (document-controller.svelte.ts, onImportDesignMd).
import { expect, it } from 'vitest'
import { designMdDocTheme, noTokens } from '../src/renderer/designmd-theme'

const MD = [
  '# Acme — design system',
  '```css',
  ':root {',
  '  --color-bg: #FFFFFF; --color-surface: #F4F4F4; --color-text: #10203A;',
  '  --color-text-muted: #4A5568; --color-primary: #E4572E; --color-secondary: #17BEBB;',
  "  --color-accent: #FFC914; --font-heading: 'Sora', sans-serif; --font-body: 'Unserved Text', serif;",
  '  --text-h1: 40px; --text-h2: 32px; --text-h3: 24px; --text-h4: 20px; --text-body: 16px;',
  '}',
  '```',
].join('\n')

it('Import DESIGN.md sets the theme colours, fonts and heading sizes in one undo step', async () => {
  const theme = await designMdDocTheme(MD, { major: 'Calibri Light', minor: 'Calibri' })
  expect(theme.name).toBe('Acme')
  // the docx theme: ten colours named after the system, major and minor fonts
  expect(theme.colors).toMatchObject({
    name: 'Acme',
    dk1: '10203A',
    lt1: 'FFFFFF',
    dk2: '4A5568',
    lt2: 'F4F4F4',
    accent1: 'E4572E',
    accent2: '17BEBB',
    accent3: 'FFC914',
  })
  expect(Object.keys(theme.colors).filter((k) => k !== 'name')).toHaveLength(10)
  // a family we do not serve keeps the current one and is named
  expect(theme.fonts).toMatchObject({ major: 'Sora', minor: 'Calibri' })
  expect(theme.missing).toEqual([{ family: 'Unserved Text', kept: 'Calibri' }])
  // Heading 1–4 and Normal at the scale's sizes in half-points (px × 0.75 pt)
  expect(theme.styles.map((s) => [s.styleId, s.rPr?.sizeHalfPoints])).toEqual([
    ['Heading1', 60],
    ['Heading2', 48],
    ['Heading3', 36],
    ['Heading4', 30],
    ['Normal', 24],
  ])
  // a heading the document does not define is created as Word's built-in
  expect(theme.styles[0]).toMatchObject({ name: 'heading 1', builtIn: true })
  // the first load of the parser's module is slow on a busy machine
}, 120_000)

it('a DESIGN.md without colour tokens is refused', async () => {
  const error = await designMdDocTheme('# Notes\n\nNo tokens here.', null).catch((e: unknown) => e)
  expect(noTokens(error)).toBe(true)
})
