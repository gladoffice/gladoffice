// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The stars on the style cards and the style page (docs/spec/styles-site.md, Favourites).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { STYLE_FAVOURITES_KEY } from '@gladoffice/ui/style-favourites'
import { startStars } from '../src/lib/stars'

const star = (id: string) =>
  `<button type="button" class="fav-btn" data-fav="${id}" data-add="Add ${id} to favourites" data-remove="Remove ${id} from favourites" hidden></button>`
const get = (id: string) => document.querySelector<HTMLButtonElement>(`[data-fav="${id}"]`)!
const stored = () => JSON.parse(localStorage.getItem(STYLE_FAVOURITES_KEY) ?? '[]') as string[]

let stop = () => {}
afterEach(() => {
  stop()
  localStorage.clear()
  document.body.replaceChildren()
})

it('stars show and toggle the shared favourites, and follow changes from other tabs', async () => {
  localStorage.setItem(STYLE_FAVOURITES_KEY, JSON.stringify(['memphis']))
  document.body.innerHTML = `<ul><li><a href="/styles/woodcut">Woodcut</a>${star('woodcut')}</li><li><a href="/styles/memphis">Memphis</a>${star('memphis')}</li></ul><h1>Woodcut ${star('woodcut')}</h1>`
  stop = startStars(document)
  // shown, and pressed as the stored list says
  expect(get('woodcut').hidden).toBe(false)
  expect(get('woodcut').getAttribute('aria-pressed')).toBe('false')
  expect(get('woodcut').getAttribute('aria-label')).toBe('Add woodcut to favourites')
  expect(get('memphis').getAttribute('aria-pressed')).toBe('true')
  expect(get('memphis').getAttribute('aria-label')).toBe('Remove memphis from favourites')
  // a click toggles it, newest first, and every star of that style follows
  get('woodcut').click()
  expect(stored()).toEqual(['woodcut', 'memphis'])
  const both = [...document.querySelectorAll<HTMLButtonElement>('[data-fav="woodcut"]')]
  expect(both.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'true'])
  both[1]!.click()
  expect(stored()).toEqual(['memphis'])
  expect(both.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false'])
  // another tab: the storage event
  localStorage.setItem(STYLE_FAVOURITES_KEY, JSON.stringify(['woodcut']))
  window.dispatchEvent(new StorageEvent('storage', { key: STYLE_FAVOURITES_KEY }))
  expect(get('woodcut').getAttribute('aria-pressed')).toBe('true')
  expect(get('memphis').getAttribute('aria-pressed')).toBe('false')
  // a star added later (the browser's own results) is shown too
  const li = document.createElement('li')
  li.innerHTML = star('bauhaus')
  document.querySelector('ul')!.append(li)
  await new Promise((r) => setTimeout(r, 0))
  expect(get('bauhaus').hidden).toBe(false)
  expect(get('bauhaus').getAttribute('aria-pressed')).toBe('false')
})

it('the card star has no round background and draws its own edge and halo on any picture', () => {
  const css = readFileSync(join(__dirname, '../src/styles/site.css'), 'utf8')
  const rule = (selector: string) => {
    const start = css.indexOf(`\n${selector} {`)
    expect(start).toBeGreaterThan(-1)
    return css.slice(start, css.indexOf('}', start))
  }
  const base = rule('.fav-btn')
  expect(base).not.toMatch(/background:(?!\s*(?:transparent|none))/)
  expect(base).not.toMatch(/box-shadow/)
  expect(css).not.toMatch(/\.fav-btn:hover\s*\{[^}]*background:\s*var/)
  // one glow for every star toggle, the style page's beside its name included (owner, 2026-11-17)
  const glow = rule('.fav-btn svg')
  expect(glow).toContain('var(--on-picture-edge)')
  expect(glow).toContain('var(--on-picture-halo)')
  const filters = css.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{}]*\{[^}]*\bfilter:/g) ?? []
  expect(filters.filter((r) => /fav/.test(r)).map((r) => r.slice(0, r.indexOf('{')).trim())).toEqual([
    '.fav-btn svg',
  ])
  const tokens = readFileSync(join(__dirname, '../../../packages/ui/src/tokens.css'), 'utf8')
  expect(tokens).toMatch(/--on-picture-edge:/)
  expect(tokens).toMatch(/--on-picture-halo:/)
})
