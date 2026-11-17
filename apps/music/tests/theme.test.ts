// SPDX-License-Identifier: Apache-2.0
/// <reference types="node" />
import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
const css = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../src/music.css'),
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
    expect(css).not.toMatch(new RegExp(`--music-${name}:`))
    expect(css).toContain(`var(--music-${name})`)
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
  const desktop: [string, RegExp][] = [
    ['.music-bar-number', /height: 24px[\s\S]*font: 11px/],
    ['.music-chord', /min-width: 24px[\s\S]*min-height: 24px/],
    ['.music-track-name', /min-height: 24px/],
    ['.music-toggle', /width: 28px[\s\S]*height: 28px/],
    ['.music-step', /height: 24px/],
    ['.music-chip-button', /min-height: 28px/],
    ['.music-chip button', /min-width: 24px[\s\S]*min-height: 24px/],
    ['.music-check', /min-height: 28px/],
    ['.music-disclosure', /min-height: 28px/],
    [".music-field input[type='range']", /height: 24px/],
    ['.music-scrubber', /height: 24px/],
    ['.music-cursor-handle', /width: 24px/],
  ]
  for (const [selector, size] of desktop) expect(rule(selector), selector).toMatch(size)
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
    '.music-panel select',
    '.music-bar-number',
  ])
    expect(coarse, selector).toContain(selector)
  expect(coarse).toContain('min-height: 44px')
})
