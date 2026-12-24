// SPDX-License-Identifier: Apache-2.0
// Kind colours (docs/spec/shell.md, Kind colours): every pair of a colour and what sits
// on it, computed with the WCAG 2 contrast formula, in both themes.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
const tokensCss = read('../../../packages/ui/src/tokens.css')
const shellCss = ['styles', 'home', 'panels'].map((name) => read(`../src/${name}.css`)).join('\n')
const artboardCss = read('../../../packages/artboard/src/theme.css')

/** the custom properties of the first rule whose selector starts with `selector` */
function block(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(selector)
  if (start < 0) throw new Error(`no rule ${selector}`)
  const open = css.indexOf('{', start)
  const body = css.slice(open + 1, css.indexOf('}', open))
  const props: Record<string, string> = {}
  // a shared token's var() reads as its fallback, that token's own value (theme.test.ts)
  for (const [, name, value] of body.matchAll(/(--[\w-]+):\s*([^;]+);/g))
    props[name!] = value!.trim().replace(/^var\(--[\w-]+, (#[0-9a-f]+)\)$/i, '$1')
  return props
}

function luminance(hex: string): number {
  const rgb = /^#([0-9a-f]{6})$/i.exec(hex)?.[1]
  if (!rgb) throw new Error(`not a #rrggbb colour: ${hex}`)
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(rgb.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

const light = block(tokensCss, ':root {')
const dark = block(tokensCss, "[data-theme='dark'] {")
const systemDark = block(tokensCss, ":root:not([data-theme='light']):not([data-theme='dark']) {")
const themes = [
  { name: 'light', tokens: light, surfaces: [light['--surface']!, '#f8fafc'] },
  { name: 'dark', tokens: { ...light, ...dark }, surfaces: [dark['--surface']!, '#1a1a1a'] },
]
/** the viewers' soft tiles, dark glyphs and accents (viewers, owner 2026-11-12); hex shows unknown files (conversions.md) */
const viewers = {
  ebook: ['#dbb48f', '#3e2814'],
  archive: ['#c2cad6', '#2f3846'],
  font: ['#9dbfe0', '#173048'],
  email: ['#a3deea', '#12444e'],
  calendar: ['#efdc8c', '#4e410b'],
  notebook: ['#a8dcbf', '#1c452e'],
  video: ['#bcbdf3', '#1b1d95'],
  model: ['#f6bf8c', '#582e07'],
  hex: ['#f0b7cf', '#651537'],
  // Beta: DjVu & XPS, CAD drawing (lead's choice, 2026-11-12; the owner confirms)
  paged: ['#e0ace3', '#471d4c'],
  cad: ['#feaca1', '#5c1d1a'],
} as const
const kinds = [
  'design',
  'web',
  'slides',
  'code',
  'music',
  'audio',
  'svg',
  'scene3d',
  'movie',
  ...(Object.keys(viewers) as (keyof typeof viewers)[]),
  'subtitles',
  'convert',
] as const

describe('kind colours', () => {
  it('the owner-chosen base colours are the tiles', () => {
    expect(kinds.slice(0, 9).map((k) => light[`--kind-${k}`])).toEqual([
      '#f4b400',
      '#65af06',
      '#d33922',
      '#24292f',
      '#c2185b',
      // Audio is teal (audio.md; owner decision 2026-11-11)
      '#0097a7',
      // SVG is orange (svg-editor.md; lead's choice 2026-11-12, owner to confirm)
      '#795548',
      // the 3D editor is a saturated orange (scene3d.md; to be confirmed by the owner)
      '#f57c00',
      // Video is indigo (video.md, 2; proposed 2026-11-12, owner to confirm)
      '#4f52e5',
    ])
    expect(light['--color-ai-action']).toBe('#7c4dff')
  })

  it('text on every kind accent and its hover reaches 4.5:1 in both themes', () => {
    for (const { name, tokens } of themes)
      for (const kind of kinds)
        for (const fill of [`--kind-${kind}-accent`, `--kind-${kind}-accent-hover`]) {
          const ratio = contrast(tokens[`--kind-${kind}-on-accent`]!, tokens[fill]!)
          expect(ratio, `${name} ${fill}`).toBeGreaterThanOrEqual(4.5)
        }
  })

  it('every kind accent reads as text on the surfaces in both themes', () => {
    for (const { name, tokens, surfaces } of themes)
      for (const kind of kinds)
        for (const surface of surfaces) {
          const ratio = contrast(tokens[`--kind-${kind}-accent`]!, surface)
          expect(ratio, `${name} ${kind} on ${surface}`).toBeGreaterThanOrEqual(4.5)
        }
  })

  it('every viewer has its soft tile and a dark glyph at 4.5:1 or more on it', () => {
    for (const [kind, [tile, glyph]] of Object.entries(viewers)) {
      expect(light[`--kind-${kind}`], kind).toBe(tile)
      expect(light[`--kind-${kind}-ink`], kind).toBe(glyph)
      expect(contrast(glyph, tile), kind).toBeGreaterThanOrEqual(4.5)
      // the accent reads as text on the editor's grey panel too
      expect(contrast(light[`--kind-${kind}-accent`]!, '#f6f7f9'), kind).toBeGreaterThanOrEqual(4.5)
    }
    // the shell's tiles take the dark glyph; the Other viewers page card stays neutral
    for (const kind of Object.keys(viewers))
      expect(block(shellCss, `.${kind} {`)['--gladoffice-tile-glyph'], kind).toBe(
        `var(--kind-${kind}-ink)`,
      )
    expect(block(shellCss, '.viewers {')['--file-tile']).toBe('var(--text-secondary)')
  })

  it('Batch convert is split diagonally into the logo red and blue, with a blue fallback in both themes', () => {
    // the logo's own coral and sky (the brand tokens), the same in both themes
    expect([light['--brand-coral'], light['--brand-sky']]).toEqual(['#ff5a5f', '#0ea5e9'])
    expect(dark['--brand-coral']).toBeUndefined()
    expect(dark['--brand-sky']).toBeUndefined()
    // a hard split, red in the top-left triangle and blue in the bottom-right, not a blend
    expect(light['--kind-convert-tile']).toBe(
      'linear-gradient(135deg, var(--brand-coral) 50%, var(--brand-sky) 50%)',
    )
    for (const tokens of [dark, systemDark]) expect(tokens['--kind-convert-tile']).toBeUndefined()
    // no rainbow stops are left
    for (const tokens of [light, dark, systemDark])
      expect(Object.keys(tokens).filter((name) => /^--kind-convert-\d$/.test(name))).toEqual([])
    // the solid fallback is the logo blue in both themes
    expect(light['--kind-convert']).toBe('var(--brand-sky)')
    for (const tokens of [dark, systemDark]) expect(tokens['--kind-convert']).toBeUndefined()
    // the white arcs read on both halves (owner decision 2026-10-20 allows a tile below 3:1)
    for (const half of ['#ff5a5f', '#0ea5e9'])
      expect(contrast('#ffffff', half), half).toBeGreaterThanOrEqual(2.7)
    // both halves stand out from the surface in each theme
    for (const { name, surfaces } of themes)
      for (const half of ['#ff5a5f', '#0ea5e9'])
        for (const surface of surfaces)
          expect(contrast(half, surface), `${name} ${half}`).toBeGreaterThanOrEqual(2.5)
    // the accent is the logo blue's family and reads as text in each theme
    expect([light, dark, systemDark].map((t) => t['--kind-convert-accent'])).toEqual([
      '#0369a1',
      '#38bdf8',
      '#38bdf8',
    ])
    for (const { name, tokens, surfaces } of themes)
      for (const surface of surfaces)
        expect(contrast(tokens['--kind-convert-accent']!, surface), name).toBeGreaterThanOrEqual(
          4.5,
        )
    expect(block(shellCss, '.convert {')).toEqual({
      '--file-color': 'var(--kind-convert-accent)',
      '--file-tile': 'var(--kind-convert)',
      '--file-on': 'var(--kind-convert-on-accent)',
    })
    expect(shellCss).toMatch(/\.file-tile\.convert \{[^}]*background: var\(--kind-convert-tile\);/)
    const icons = read('../src/icons.ts')
    expect(icons).toMatch(/\bconvert: convertArcs\b/)
    expect(icons).not.toMatch(/\bFiles\b/)
  })

  it("Audio's teal reads as text on the editor's grey panel", () => {
    // the light accent is #00838F darkened by the smallest step that passes (shell.md)
    expect(contrast(light['--kind-audio-accent']!, '#f6f7f9')).toBeGreaterThanOrEqual(4.5)
  })

  it("the 3D editor's orange reads as text on the editor's grey panel", () => {
    expect(contrast(light['--kind-scene3d-accent']!, '#f6f7f9')).toBeGreaterThanOrEqual(4.5)
  })

  it("the Subtitle editor's blue grey reads as text on the editor's grey panel", () => {
    // proposed 2026-12-24, to be confirmed (shell.md, Kind colours)
    expect(light['--kind-subtitles']).toBe('#546e7a')
    expect(contrast(light['--kind-subtitles-accent']!, '#f6f7f9')).toBeGreaterThanOrEqual(4.5)
    expect(block(shellCss, '.subtitles {')).toEqual({
      '--file-color': 'var(--kind-subtitles-accent)',
      '--file-tile': 'var(--kind-subtitles)',
      '--file-on': 'var(--kind-subtitles-on-accent)',
    })
  })

  it('the svg kind has its tile, tab icon and File button colour', () => {
    expect([light, dark, systemDark].map((t) => t['--kind-svg-accent'])).toEqual([
      '#6d4c41',
      '#bcaaa4',
      '#bcaaa4',
    ])
    expect(block(shellCss, '.svg {')).toEqual({
      '--file-color': 'var(--kind-svg-accent)',
      '--file-tile': 'var(--kind-svg)',
      '--file-on': 'var(--kind-svg-on-accent)',
    })
    expect(read('../src/icons.ts')).toMatch(/\bsvg: strokeGlyph\(PenTool\)/)
  })

  it('text on the video accent reaches 4.5:1 in both themes', () => {
    expect([light, dark, systemDark].map((t) => t['--kind-movie-accent'])).toEqual([
      '#4347d9',
      '#9fa5ff',
      '#9fa5ff',
    ])
    expect([light, dark].map((t) => t['--kind-movie-accent-hover'])).toEqual(['#3337b8', '#b9bdff'])
    // white on the light accent, #18191D on the dark one, and the light accent as text on
    // the editor's grey panel (shell.md, Kind colours)
    expect(contrast('#ffffff', light['--kind-movie-accent']!)).toBeGreaterThanOrEqual(6.6)
    expect(contrast('#18191d', dark['--kind-movie-accent']!)).toBeGreaterThanOrEqual(7.7)
    expect(contrast(light['--kind-movie-accent']!, '#f6f7f9')).toBeGreaterThanOrEqual(4.5)
    // a video tab's tile: the video document's own class, never the Video viewer's neutral one
    expect(block(shellCss, '.movie {')).toEqual({
      '--file-color': 'var(--kind-movie-accent)',
      '--file-tile': 'var(--kind-movie)',
      '--file-on': 'var(--kind-movie-on-accent)',
    })
    expect(read('../src/icons.ts')).toMatch(/\bmovie: strokeGlyph\(Clapperboard\)/)
  })

  it("tile glyphs are white on every editor's tile", () => {
    // Glyph colour is fixed white by owner decision (2026-10-20), even where it falls
    // below 3:1 (Design's amber, Code's lime), so no glyph contrast is asserted; only the
    // viewers' soft tiles take their dark `-ink` (above).
    const shell = block(shellCss, ':root {')
    expect(shell['--gladoffice-tile-glyph']).toBe('#ffffff')
    expect(shellCss).toMatch(/\.file-tile \{[^}]*color: var\(--gladoffice-tile-glyph\);/)
    expect(shellCss).not.toContain('--file-glyph')
    expect(Object.keys(light).filter((name) => name.endsWith('-glyph'))).toEqual([])
  })

  it('AI controls: text on the violet and the violet as text reach 4.5:1', () => {
    for (const { name, tokens, surfaces } of themes) {
      for (const fill of ['--color-ai-action', '--color-ai-action-hover'])
        expect(
          contrast(tokens['--color-ai-action-text']!, tokens[fill]!),
          `${name} ${fill}`,
        ).toBeGreaterThanOrEqual(4.5)
      for (const surface of surfaces)
        expect(contrast(tokens['--color-ai-action']!, surface), name).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('the system dark theme repeats the dark tokens', () => {
    for (const [name, value] of Object.entries(dark))
      if (name.startsWith('--kind-') || name.startsWith('--color-ai-'))
        expect(systemDark[name], name).toBe(value)
  })
})

describe('the artboard accent per kind', () => {
  // the island loads tokens.css with the theme: a `var(--token)` is that token in the theme
  const resolved = (props: Record<string, string>, tokens: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(props).map(([name, value]) => {
        const token = /^var\((--[\w-]+)\)$/.exec(value)?.[1]
        return [name, token && tokens[token] ? tokens[token] : value]
      }),
    )
  const lightBase = resolved(block(artboardCss, '.gladoffice-artboard {'), light)
  const darkBase = resolved(block(artboardCss, ".gladoffice-artboard[data-theme='dark'] {"), {
    ...light,
    ...dark,
  })
  const scales = [
    { kind: 'default', token: undefined, light: lightBase, dark: darkBase },
    ...(
      [
        ['design', 'design'],
        ['site', 'web'],
        ['deck', 'slides'],
        ['video', 'movie'],
      ] as const
    ).map(([kind, token]) => ({
      kind,
      token,
      light: block(artboardCss, `.gladoffice-artboard[data-kind='${kind}'],`),
      dark: block(artboardCss, `.gladoffice-artboard[data-kind='${kind}'][data-theme='dark'],`),
    })),
  ]
  const brand = (scale: Record<string, string>, step: number) => scale[`--color-brand-${step}`]!

  it('takes the same colours as the shared kind tokens', () => {
    for (const { kind, token, light: l, dark: d } of scales) {
      if (!token) continue
      expect(brand(l, 400), kind).toBe(light[`--kind-${token}`])
      expect(brand(l, 600), kind).toBe(light[`--kind-${token}-accent`])
      expect(brand(l, 700), kind).toBe(light[`--kind-${token}-accent-hover`])
      expect(brand(d, 600), kind).toBe(dark[`--kind-${token}-accent`])
      expect(brand(d, 700), kind).toBe(dark[`--kind-${token}-accent-hover`])
    }
  })

  it('buttons, text and indicators reach AA in both themes', () => {
    for (const { kind, light: l, dark: d } of scales)
      for (const [name, scale, base] of [
        ['light', l, lightBase],
        ['dark', d, { ...lightBase, ...darkBase }],
      ] as const) {
        const at = `${kind} ${name}`
        const onBrand = base['--color-on-brand']!
        const surface = base['--color-surface']!
        // buttons: on-brand text on 600 and its 700 hover
        expect(contrast(onBrand, brand(scale, 600)), at).toBeGreaterThanOrEqual(4.5)
        expect(contrast(onBrand, brand(scale, 700)), at).toBeGreaterThanOrEqual(4.5)
        // text in 600 and 700 on panels and on the 50 and 100 tints of selected items
        for (const bg of [surface, base['--color-ink-50']!, brand(scale, 50)]) {
          expect(contrast(brand(scale, 600), bg), `${at} 600 on ${bg}`).toBeGreaterThanOrEqual(4.5)
          expect(contrast(brand(scale, 700), bg), `${at} 700 on ${bg}`).toBeGreaterThanOrEqual(4.5)
        }
        expect(contrast(brand(scale, 700), brand(scale, 100)), at).toBeGreaterThanOrEqual(4.5)
        // icons in 600 on the 100 tint, and thin indicators in 500 on panels
        expect(contrast(brand(scale, 600), brand(scale, 100)), at).toBeGreaterThanOrEqual(3)
        expect(contrast(brand(scale, 500), surface), at).toBeGreaterThanOrEqual(3)
      }
  })
})
