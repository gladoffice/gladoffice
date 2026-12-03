// SPDX-License-Identifier: Apache-2.0
// Per-element radius in the tokens and the DESIGN.md (docs/spec/stylepick.md 8.1, Space, shape
// and depth; 8.2).
import { expect, it } from 'vitest'
import { stylePrompt } from '../src/prompt'
import { designTokens, tokensCss, tokensJson } from '../src/tokens'
import type { StylePromptData } from '../src/prompt/style-prompt'
import { promptData } from '../tools/prompts/data'

/** a style's data with the shape the test gives */
const withShape = (shape: NonNullable<StylePromptData['design']>['shape']): StylePromptData => {
  const d = promptData('risograph', 'en')
  return { ...d, design: { ...d.design!, shape } }
}
const MEDALLION = withShape({
  radius: 0.5,
  radii: { card: 0, button: 0.5, input: 0.1, badge: 0.5 },
})
const designMd = (d: StylePromptData) =>
  stylePrompt({ [d.id]: d }, d.id, { lang: 'en', purpose: 'user', kind: 'designmd' })

it('a shape with radii adds a radius token per role', () => {
  const t = designTokens(MEDALLION)
  expect(t.radii).toEqual({ card: 0, button: 9999, input: 16, badge: 9999 })
  const css = tokensCss(t)
  expect(css).toContain('--radius-card: 0;')
  expect(css).toContain('--radius-button: 9999px;')
  expect(css).toContain('--radius-input: 16px;')
  expect(css).not.toContain('--radius-image')
  const json = tokensJson(t) as { radius: Record<string, { $value: { value: number } }> }
  expect(json.radius.button!.$value.value).toBe(9999)
  expect(json.radius.md).toBeDefined()
})

it('the component recipes take their corners from the role tokens', async () => {
  const text = await designMd(MEDALLION)
  expect(text).toMatch(/border-radius: var\(--radius-button\)/)
  expect(text).toMatch(/border-radius: var\(--radius-input\)/)
  expect(text).toMatch(/border-radius: var\(--radius-card\)/)
  expect(text).toMatch(/border-radius: var\(--radius-badge\)/)
})

it('a shape without radii writes the tokens as before', async () => {
  const plain = withShape({ radius: 0.08 })
  const t = designTokens(plain)
  expect(t.radii).toEqual({})
  expect(tokensCss(t)).not.toMatch(/--radius-(card|button|input|image|badge)/)
  const text = await designMd(plain)
  expect(text).not.toMatch(/--radius-(card|button|input|image|badge)/)
  expect(text).toMatch(/border-radius: var\(--radius-lg\)/)
})
