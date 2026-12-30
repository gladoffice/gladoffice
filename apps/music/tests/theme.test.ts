// SPDX-License-Identifier: Apache-2.0
/// <reference types="node" />
import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
// the chord symbols' rules are a file of their own
const css = ['music.css', 'chords.css']
  .map((name) =>
    readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../src', name), 'utf8'),
  )
  .join('\n')
const cursorCss = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../src/cursor.css'),
  'utf8',
)
const chordsCss = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../src/chords.css'),
  'utf8',
)
const tokens = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../../../packages/ui/src/tokens.css'),
  'utf8',
)

it('music feedback overlays use shared light and dark tokens while paper stays fixed', () => {
  for (const name of [
    'select',
    'select-edge',
    'cursor',
    'loop',
    'bar-number',
    'issue',
    'chord-hover',
  ]) {
    expect(css + cursorCss + chordsCss).not.toMatch(new RegExp(`--music-${name}:`))
    expect(css + cursorCss + chordsCss).toContain(`var(--music-${name})`)
    // Light, explicit dark and system-dark each supply feedback colours.
    expect(tokens.match(new RegExp(`--music-${name}:`, 'g'))).toHaveLength(3)
  }
  expect(css).toContain('--music-paper: #ffffff')
  expect(css).toContain('--music-ink: #000000')
  expect(css).toContain('--music-paper-edge: rgb(0 0 0 / 12%)')
})

/** The declarations of the first rule whose selector list is exactly `selector`. */
function rule(selector: string, source = css): string {
  const at = source.indexOf(`\n${selector} {`)
  const start = at < 0 ? source.indexOf(`${selector} {`) : at
  expect(start, selector).toBeGreaterThanOrEqual(0)
  return source.slice(start, source.indexOf('}', start))
}

it('music controls meet the desktop hit-area sizes and grow to 44 px on touch', () => {
  const trackControls = readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), '../src/track-controls.css'),
    'utf8',
  )
  const desktop: [string, RegExp, string?][] = [
    ['.music-bar-number', /height: 24px[\s\S]*font: 11px/],
    [
      '.music-chord',
      /--target: max\(24px, 24px \/ var\(--music-zoom, 1\)\)[\s\S]*min-width: var\(--target\)[\s\S]*min-height: var\(--target\)/,
      chordsCss,
    ],
    ['.music-track-name', /min-height: 24px/],
    ['.music-toggle', /width: 28px[\s\S]*height: 28px/, trackControls],
    ['.music-step', /height: 24px/],
    ['.music-chip-button', /min-height: 28px/],
    ['.music-chip button', /min-width: 24px[\s\S]*min-height: 24px/],
    ['.music-check', /min-height: 28px/],
    ['.music-disclosure', /min-height: 28px/],
    [".music-field input[type='range']", /height: 24px/],
    ['.music-scrubber', /height: 24px/],
  ]
  for (const [selector, size, source] of desktop)
    expect(rule(selector, source), selector).toMatch(size)
  expect(rule('.music-cursor-handle', cursorCss)).toMatch(/width: 24px/)
  // every select, field and slider (the Transpose popover's included) is the shared form
  // control: the root opts in and no local rule draws a select of its own
  const editor = readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), '../src/MusicEditor.svelte'),
    'utf8',
  )
  expect(editor).toContain('class="gladoffice-music gladoffice-form"')
  expect(css).not.toMatch(
    /(^|\n)[^@{}\n]*(?<![\w-])select(?![\w-])[^{}]*\{[^}]*(border|background):/,
  )
  expect(css).not.toMatch(/accent-color/)
  // touch: one block at the end of the file
  const coarse = css.slice(css.lastIndexOf('@media (pointer: coarse)'))
  expect(css.indexOf('@media (pointer: coarse)')).toBe(css.lastIndexOf('@media (pointer: coarse)'))
  expect(coarse.trim().endsWith('}')).toBe(true)
  for (const selector of [
    '.music-tool',
    '.music-toggle',
    '.music-tab',
    '.music-chip-button',
    '.music-step',
    '.music-menu button',
    '.music-panel .gladoffice-select > button',
    '.music-bar-number',
  ])
    expect(coarse, selector).toContain(selector)
  expect(coarse).toContain('min-height: 44px')
})

/** the custom properties of the first rule whose selector starts with `selector` */
function props(selector: string): Record<string, string> {
  const start = tokens.indexOf(selector)
  expect(start, selector).toBeGreaterThanOrEqual(0)
  const open = tokens.indexOf('{', start)
  const out: Record<string, string> = {}
  for (const [, name, value] of tokens
    .slice(open + 1, tokens.indexOf('}', open))
    .matchAll(/(--[\w-]+):\s*([^;]+);/g))
    out[name!] = value!.trim()
  return out
}
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const luminance = (c: number[]) => {
  const [r, g, b] = c.map((v) => {
    const x = v / 255
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

// docs/spec/music/editor.md, Top row; docs/spec/shell.md, UI consistency (4.5:1 for chrome text)
it("a pressed toolbar button's label reaches 4.5:1 on its kind fill in both themes", () => {
  const toolbar = readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), '../src/MusicToolbar.svelte'),
    'utf8',
  )
  const pressed = rule(".music-toolbar .music-tool[aria-pressed='true']", toolbar)
  expect(pressed).toContain('background: color-mix(in srgb, var(--accent) 14%, transparent)')
  expect(pressed).toContain('color: var(--accent-dark)')
  expect(rule('.gladoffice-music')).toContain('--accent-dark: var(--kind-music-accent-hover)')
  const light = props(':root {')
  for (const [name, theme] of [
    ['light', light],
    ['dark', { ...light, ...props("[data-theme='dark'] {") }],
    [
      'system dark',
      { ...light, ...props(":root:not([data-theme='light']):not([data-theme='dark']) {") },
    ],
  ] as const) {
    const accent = rgb(theme['--kind-music-accent']!)
    const panel = rgb(theme['--surface-subtle']!)
    // the 14 % fill over the toolbar's panel, as the browser mixes it
    const fill = accent.map((v, i) => v * 0.14 + panel[i]! * 0.86)
    expect(contrast(rgb(theme['--kind-music-accent-hover']!), fill), name).toBeGreaterThanOrEqual(
      4.5,
    )
  }
})

it('a looped bar number keeps its own colour; the loop band alone shows the loop', () => {
  expect(css).not.toMatch(/\.music-bar-number\.looped\s*\{[^}]*color:/)
  expect(css).toMatch(/\.music-loop-band\s*\{[^}]*background: var\(--music-loop\)/)
})

it('the playing cursor moves on its own layer: a transform, never left', () => {
  for (const selector of ['.music-cursor', '.music-cursor-handle'])
    expect(rule(selector, cursorCss), selector).toMatch(/left: 0;[\s\S]*will-change: transform/)
  const view = readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), '../src/ScoreView.svelte'),
    'utf8',
  )
  const marks = view.slice(view.indexOf("class={['music-cursor'"), view.indexOf('=> grabCursor('))
  expect(marks.match(/style:transform="translateX\(\{cursor\.x\}px\)"/g)).toHaveLength(2)
  expect(marks).not.toContain('style:left')
  // playing, it glides between placements as long as their interval (cursor-follow.ts)
  expect(rule('.music-cursor.gliding,\n.music-cursor-handle.gliding', cursorCss)).toContain(
    'transition: transform var(--music-glide) linear',
  )
  expect(marks.match(/style:--music-glide="\{glide\}ms"/g)).toHaveLength(2)
  expect(marks).toContain('{ grabbed: !!grab, gliding }')
})
