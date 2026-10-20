// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/fonts.md, Exports (page pictures): a picture carries only the font files its
// characters use, not every slice of every family it names.
import { afterEach, expect, it, vi } from 'vitest'
import { pictureFonts } from '../src/picture'

afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(document, 'styleSheets')
  document.body.replaceChildren()
})

/** A @font-face rule as the CSSOM gives it (jsdom's drops `src` and `unicode-range`). */
function face(family: string, file: string, range?: string, weight?: string) {
  const props: Record<string, string> = {
    'font-family': `"${family}"`,
    src: `url("/f/${file}") format("woff2")`,
    ...(range ? { 'unicode-range': range } : {}),
    ...(weight ? { 'font-weight': weight } : {}),
  }
  return {
    type: 5,
    parentStyleSheet: null,
    cssText: `@font-face { ${Object.entries(props)
      .map(([k, v]) => `${k}: ${v};`)
      .join(' ')} }`,
    style: { getPropertyValue: (name: string) => props[name] ?? '' },
  }
}

const SHEETS = [
  {
    cssRules: [
      face('Sliced', 'spring.woff2', 'U+6625, U+65E5'),
      // covers $ too, but the later Latin slice draws it
      face('Sliced', 'dragon.woff2', 'U+24, U+9F8D'),
      face('Kana', 'kana.woff2', 'U+3040-309F'),
      // declared after the slices, as Google's: it draws the ASCII they also cover
      face('Sliced', 'latin.woff2', 'U+0000-00FF'),
      face('Unused', 'unused.woff2'),
      // a weight the page does not draw
      face('Sliced', 'bold.woff2', 'U+0000-00FF', '700'),
      // no regular face: the nearest heavier one draws regular text, not the heaviest
      face('Heavy', 'heavy-700.woff2', undefined, '600 700'),
      face('Heavy', 'heavy-900.woff2', undefined, '900'),
      { type: 4, cssRules: [face('Sliced', 'upper.woff2', 'U+00C9')] },
    ],
  },
  {
    get cssRules(): never {
      throw new DOMException('another origin', 'SecurityError')
    },
  },
]

function setUp(text: string) {
  Object.defineProperty(document, 'styleSheets', { configurable: true, get: () => SHEETS })
  const page = document.createElement('div')
  const box = document.createElement('p')
  box.style.fontFamily = 'Sliced, "Kana", Heavy, sans-serif'
  box.textContent = text
  page.append(box)
  document.body.append(page)
  const fetched: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      fetched.push(new URL(url).pathname)
      return new Response(new Uint8Array([1, 2, 3]))
    }),
  )
  return { page, fetched }
}

it('a page picture inlines only the font slices its characters use', async () => {
  const { page, fetched } = setUp('春日 abc é $5')
  const font = await pictureFonts()(page)
  expect(font).not.toBe(false)
  const css = (font as { cssText: string }).cssText
  // the Latin slice, the slice with the two Han characters, (é upper-cased) the É slice, and the
  // nearest weight of a family without a regular face
  expect(fetched.sort()).toEqual([
    '/f/heavy-700.woff2',
    '/f/latin.woff2',
    '/f/spring.woff2',
    '/f/upper.woff2',
  ])
  expect(css.match(/@font-face/g)).toHaveLength(4)
  expect(css).toContain('url("data:font/woff2;base64,AQID")')
  expect(css).not.toContain('/f/')
  expect(css).toMatch(/unicode-range:\s*U\+6625/i)
})

it('a picture fetches each font file once per export and inlines nothing it does not draw', async () => {
  const { page, fetched } = setUp('日')
  const fonts = pictureFonts()
  await fonts(page)
  await fonts(page)
  expect(fetched.sort()).toEqual(['/f/heavy-700.woff2', '/f/latin.woff2', '/f/spring.woff2'])
  // a picture without text in any declared family carries no fonts
  const other = document.createElement('div')
  other.style.fontFamily = 'serif'
  other.textContent = 'plain'
  document.body.append(other)
  expect(await fonts(other)).toBe(false)
})
