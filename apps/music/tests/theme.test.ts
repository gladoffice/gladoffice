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
    'loop-band',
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
