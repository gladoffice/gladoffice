// SPDX-License-Identifier: Apache-2.0
// The color-scheme meta follows the theme the reader picked (docs/spec/shell.md, Theme).
import { afterEach, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTheme } from '../../src/protocol'

afterEach(() => document.head.replaceChildren())

it('the page declares both color schemes and the theme toggle narrows it to the chosen one', () => {
  const html = readFileSync(join(__dirname, '..', '..', 'index.html'), 'utf8')
  expect(html).toContain('<meta name="color-scheme" content="light dark" />')
  const meta = document.head.appendChild(document.createElement('meta'))
  meta.name = 'color-scheme'
  meta.content = 'light dark'
  setTheme('dark')
  expect(meta.content).toBe('dark')
  setTheme('light')
  expect(meta.content).toBe('light')
  // following the system again: both, so the browser's own parts follow it before CSS loads
  setTheme('system')
  expect(meta.content).toBe('light dark')
  // an editor frame has no such meta: nothing to update, no error
  meta.remove()
  setTheme('dark')
})
