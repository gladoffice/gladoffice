// SPDX-License-Identifier: Apache-2.0
// The DESIGN.md prompt kind (docs/spec/stylepick.md 8.1, DESIGN.md).
import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import { stylePrompt, withExamples, withGuide, type PromptExample } from '../src/prompt'
import { contrast } from '../src/core/color'
import { PROMPT_EN } from '../src/prompt/strings'
import { promptData } from '../tools/prompts/data'

const LANGS = ['en', 'zh', 'fr', 'es', 'ja', 'ko'] as const
const STYLES = ['risograph', 'xerox-zine', 'soft-3d', 'swiss']
const EXAMPLES: PromptExample[] = [{ kind: 'page', url: 'https://example.test/style' }]
const GUIDE = { title: 'Design guide', text: 'Guide text.' }
const d = PROMPT_EN.designmd

const designMd = (id: string, lang = 'en', extra: Record<string, unknown> = {}) =>
  stylePrompt({ [id]: promptData(id, lang as 'en') }, id, {
    lang,
    purpose: 'user',
    kind: 'designmd',
    ...extra,
  })

/** a `--name: value;` token from the first (light) block of the CSS */
const token = (text: string, name: string) => new RegExp(`--${name}: ([^;]+);`).exec(text)?.[1]

it('a DESIGN.md has the ten sections in order with CSS tokens for light and dark', async () => {
  const data = promptData('risograph', 'en')
  const text = await designMd('risograph', 'en', { examples: EXAMPLES, guide: GUIDE })
  expect(text.startsWith(`# ${d.title.replace('{name}', data.name)}\n`)).toBe(true)
  const headings = [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1])
  expect(headings).toEqual([
    d.colours,
    d.typography,
    d.space,
    d.components,
    d.layout,
    d.pictures,
    d.materials,
    d.never,
    PROMPT_EN.check!.title,
    PROMPT_EN.examples!.title,
    GUIDE.title,
  ])
  // the look and the copy voice open the file
  expect(text.split('\n## ')[0]).toContain(data.look)
  expect(text.split('\n## ')[0]).toContain(data.voice)
  // every colour token in :root, again for the other scheme
  const blocks = [...text.matchAll(/```css\n([\s\S]+?)```/g)].map((m) => m[1]!)
  const css = blocks.join('\n')
  const names = ['bg', 'surface', 'text', 'text-muted', 'primary', 'secondary', 'accent', 'border']
  // the colour block comes first, under Colour tokens
  expect(text.indexOf('```css')).toBeGreaterThan(text.indexOf(`## ${d.colours}`))
  expect(text.indexOf('```css')).toBeLessThan(text.indexOf(`## ${d.typography}`))
  const [light, dark] = blocks[0]!.split('@media (prefers-color-scheme: dark)')
  for (const name of [...names, 'on-primary']) {
    expect(light, name).toMatch(new RegExp(`--color-${name}: #[0-9A-F]{6};`))
    expect(dark, name).toMatch(new RegExp(`--color-${name}: #[0-9A-F]{6};`))
  }
  expect(light).toContain(`--color-bg: ${data.palette.light.ground};`)
  expect(light).toContain(`--color-secondary: ${data.palette.light.accent};`)
  expect(dark).toContain(`--color-bg: ${data.palette.dark.ground};`)
  for (const token of ['--space-1: 4px;', '--space-9: 96px;', '--radius-md', '--shadow-2'])
    expect(css).toContain(token)
  // a single-scheme style keeps its own set in both modes
  expect(promptData('swiss', 'en').only).toBe(true)
  expect(await designMd('swiss')).not.toContain('prefers-color-scheme')
  // a dark-led style leads with its dark set and adds the light one for light mode
  const ascii = promptData('ascii', 'en')
  expect(ascii.lead).toBe('dark')
  const darkLed = await designMd('ascii')
  expect(token(darkLed, 'color-bg')).toBe(ascii.palette.dark.ground)
  expect(darkLed).toContain('@media (prefers-color-scheme: light)')
})

it('type scale ratio follows density', async () => {
  const ratios = { dense: 1.2, medium: 1.25, sparse: 1.333 } as const
  const seen = new Set<string>()
  // a style's own type ratio (8.1, Prompt fields) wins over its density's: swiss, memphis
  for (const id of [...STYLES, 'memphis', 'glassmorphism']) {
    const data = promptData(id, 'en')
    const density = data.design!.density
    seen.add(density)
    const text = await designMd(id)
    const r = data.type?.ratio ?? ratios[density]
    expect(text).toContain(`${r}`)
    expect(token(text, 'text-body')).toBe('16px')
    expect(token(text, 'text-h4')).toBe(`${Math.round(16 * r)}px`)
    expect(token(text, 'text-h1')).toBe(`${Math.round(16 * r ** 4)}px`)
    expect(token(text, 'text-display')).toBe(`${Math.round(16 * r ** 5)}px`)
    expect(token(text, 'text-small')).toBe(`${Math.round(16 / r)}px`)
    // the rem column says the same size
    expect(text).toMatch(
      new RegExp(
        `\\| ${Math.round(16 * r ** 4)} px \\| ${+(Math.round(16 * r ** 4) / 16).toFixed(3)} rem`,
      ),
    )
    // the base step is 4 px when dense, 8 px otherwise
    expect(text).toContain(d.spacing.replace('{base}', density === 'dense' ? '4' : '8'))
  }
  expect([...seen].sort()).toEqual(['dense', 'medium', 'sparse'])
})

it("radii, borders and shadows come from the style's shape", async () => {
  // square with a hard offset: no corners, a hard shadow in the text colour, no blur
  const riso = promptData('risograph', 'en')
  const square = await designMd('risograph')
  expect(riso.design!.shape.radius).toBe(0)
  expect(token(square, 'radius-md')).toBe('0')
  expect(token(square, 'radius-full')).toBe('0')
  // a soft shape: rounded corners and a blurred shadow
  const soft = promptData('soft-3d', 'en')
  const shape = soft.design!.shape
  expect(shape.radius).toBeGreaterThan(0)
  expect(shape.shadow!.blur).toBeGreaterThan(0)
  const text = await designMd('soft-3d')
  expect(token(text, 'radius-md')).toBe(`${Math.round(shape.radius * 160)}px`)
  expect(token(text, 'radius-full')).toBe('9999px')
  expect(token(text, 'shadow-1')).toContain(
    [shape.shadow!.x, shape.shadow!.y, shape.shadow!.blur]
      .map((n) => (n ? `${n}px` : '0'))
      .join(' '),
  )
  expect(token(text, 'border')).toBe(shape.outline ? expect.any(String) : 'none')
  // an outlined shape draws its border; one without a shadow says none
  const hard = await designMd('memphis')
  const memphis = promptData('memphis', 'en').design!.shape
  if (memphis.outline)
    expect(token(hard, 'border')).toMatch(
      new RegExp(`^${Math.max(1, Math.round(memphis.outline.width))}px solid var\\(--color-`),
    )
  const plain = promptData('swiss', 'en').design!.shape
  if (!plain.shadow && !plain.glow) expect(token(await designMd('swiss'), 'shadow-1')).toBe('none')
})

it('on-primary reaches 4.5:1 and failing pairs are listed under Never', async () => {
  for (const id of [...STYLES, 'memphis', 'ascii', 'glassmorphism']) {
    const data = promptData(id, 'en')
    const text = await designMd(id)
    const onPrimary = token(text, 'color-on-primary')!
    const primary = data.palette[data.lead].primary!
    const best = Math.max(contrast('#FFFFFF', primary), contrast(data.palette.light.text!, primary))
    if (best >= 4.5) expect(contrast(onPrimary, primary), id).toBeGreaterThanOrEqual(4.5)
    const never = text.split(`## ${d.never}`)[1]!.split('\n## ')[0]!
    expect(never).toContain(data.avoid)
    // every pair below AA in either scheme is a Never line, every other one is named as passing
    const failing = [...never.matchAll(/(\d+(?:\.\d+)?):1/g)].map((m) => Number(m[1]))
    for (const ratio of failing) expect(ratio, id).toBeLessThan(4.5)
    const accent = data.palette[data.lead].accent2!
    const ground = data.palette[data.lead].ground!
    const ratio = contrast(accent, ground)
    const line = `${(Math.floor(ratio * 10) / 10).toFixed(1)}:1`
    // a pair from 3:1 is the final check's, for large text only, never a Never line
    const check = text.slice(text.indexOf('## Before you finish, check'))
    if (ratio < 3) expect(never, id).toContain(line)
    else if (ratio < 4.5) {
      expect(never, id).not.toContain(line)
      expect(check, id).toContain(line)
    } else expect(text.split(`## ${d.never}`)[0], id).toContain(line)
  }
})

it('a DESIGN.md is worded as a specification, without the reference line, page plans or light touch', async () => {
  for (const id of STYLES) {
    const data = promptData(id, 'en')
    const text = await designMd(id)
    expect(text).not.toContain(PROMPT_EN.reference)
    expect(text).not.toContain(`## ${PROMPT_EN.accentOnly}`)
    expect(text).not.toContain(PROMPT_EN.forUser(data.name))
    for (const plan of Object.values(PROMPT_EN.plan))
      expect(text).not.toContain(plan(data.layouts.map((l) => l.name)).slice(0, 30))
    expect(text).toMatch(/\bAlways\b/)
    expect(text).toMatch(/\bNever\b/)
    expect(text).toMatch(/\bUse\b/)
    // a font line per family, from the font site by default
    expect(text).toContain('https://font0.gladoffice.com/')
    // the options of a page prompt apply: links, guide, font source
    const google = await designMd(id, 'en', { fonts: { source: 'google' } })
    expect(google).toContain('fonts.googleapis.com')
    const plain = await designMd(id)
    expect(await withExamples(plain, 'en', EXAMPLES)).toBe(
      await designMd(id, 'en', { examples: EXAMPLES }),
    )
    expect(withGuide(plain, GUIDE)).toBe(await designMd(id, 'en', { guide: GUIDE }))
    // purpose, plan and length change nothing
    for (const purpose of ['template', 'ai'] as const)
      expect(await designMd(id, 'en', { purpose, plan: true, length: 'short' })).toBe(plain)
  }
})

it('DESIGN.md output is stable in all six prompt languages', async () => {
  const english: Record<string, string> = {}
  const translated: Record<string, string> = {}
  for (const lang of LANGS)
    for (const id of STYLES) {
      const text = await designMd(id, lang)
      expect(text.startsWith('# ')).toBe(true)
      expect(text).toContain('```css')
      if (lang === 'en') english[id] = text
      else
        translated[`${lang} ${id}`] = createHash('sha256').update(text).digest('hex').slice(0, 16)
    }
  expect(english).toMatchSnapshot('English DESIGN.md')
  expect(translated).toMatchSnapshot('Translated DESIGN.md')
})
