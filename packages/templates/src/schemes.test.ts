// SPDX-License-Identifier: MIT
// Both colour schemes stored in website and app templates (template-semantics.md, Light and
// dark; docs/spec/editors.md, Light and dark colours, Written out).
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { colorSchemeProblems } from '../scripts/validate-core.mjs'
import { formatScheme, sameScheme, storedScheme, withScheme } from '../tools/schemes-core'
import type { ColorScheme, Template } from '@gladoffice/artboard/types'

const DIR = join(__dirname, '..', 'templates')
const files = readdirSync(DIR)
  .filter((f) => /^(website|mobile-app)-.*\.json$/.test(f))
  .sort()
const read = (f: string) => JSON.parse(readFileSync(join(DIR, f), 'utf8'))

const set = {
  ground: '#ffffff',
  surface: '#f2f2f2',
  text: '#111111',
  muted: '#555555',
  primary: '#2255cc',
  accent: '#2255cc',
  accent2: '#cc5522',
  line: '#dddddd',
}
const dark = { ...set, ground: '#101418', text: '#eeeeee', surface: '#1c2128' }

function site(): Template & { colorScheme?: ColorScheme } {
  return {
    id: 'website-x',
    name: 'Site',
    category: 'website',
    tags: ['a', 'b', 'c'],
    width: 800,
    height: 600,
    pages: [
      {
        id: 'home',
        background: '#ffffff',
        elements: [
          {
            id: 'card',
            type: 'shape',
            shape: 'rect',
            x: 0,
            y: 0,
            width: 200,
            height: 100,
            rotation: 0,
            opacity: 1,
            fill: '#f2f2f2',
            deco: 'card',
          },
          {
            id: 'body',
            type: 'text',
            x: 10,
            y: 10,
            width: 180,
            height: 30,
            rotation: 0,
            opacity: 1,
            text: 'Hello',
            fontSize: 16,
            color: '#111111',
          },
          {
            id: 'grey',
            type: 'text',
            x: 10,
            y: 50,
            width: 180,
            height: 30,
            rotation: 0,
            opacity: 1,
            text: 'Hours',
            fontSize: 16,
            color: '#bbbbbb',
          },
        ],
      },
    ],
  } as unknown as Template & { colorScheme?: ColorScheme }
}

describe('stored colour schemes', () => {
  it('the tool writes the scheme and its map after the last key, keeps every other byte and is idempotent', () => {
    const t = site()
    const text = `${JSON.stringify(t, null, 2)}\n`
    const scheme = storedScheme(t)
    expect(scheme.map?.home?.body?.text?.['#111111']).toMatch(/^#[0-9a-f]{6}$/)
    const out = withScheme(text, scheme)
    expect(out.startsWith(text.slice(0, text.lastIndexOf('\n}')))).toBe(true)
    expect(out.endsWith('\n}\n')).toBe(true)
    const back = JSON.parse(out)
    expect(back.colorScheme).toEqual(scheme)
    // a second run: the same scheme, the same text
    expect(sameScheme(back.colorScheme, storedScheme(back))).toBe(true)
    expect(withScheme(out, storedScheme(back))).toBe(out)
    // the sets on one line each, one line per element of the map
    expect(formatScheme(scheme).split('\n')[1]).toMatch(/^ {4}"light": \{"ground": "#ffffff", /)
  })

  it('a template that stores its sets keeps them; only the map is worked out again', () => {
    const t = {
      ...site(),
      colorScheme: {
        light: set,
        dark,
        map: { home: { body: { text: { '#111111': '#000000' } } } },
      },
    }
    const scheme = storedScheme(t)
    expect(scheme.light).toEqual(set)
    expect(scheme.dark).toEqual(dark)
    expect(scheme.map!.home!.body!.text!['#111111']).toBe('#eeeeee')
    expect(sameScheme(t.colorScheme, scheme)).toBe(false)
  })

  it('the validator requires a well-formed stored scheme on website and app templates', () => {
    const t = site()
    expect(colorSchemeProblems(t)[0]).toMatch(/colorScheme missing.*store-schemes/)
    expect(colorSchemeProblems({ ...t, category: 'poster' })).toEqual([])
    expect(colorSchemeProblems({ ...t, colorScheme: storedScheme(t) })).toEqual([])
    const bad = {
      ...t,
      colorScheme: {
        light: { ...set, text: '#ABCDEF' },
        dark: { ...dark, line: undefined },
        shown: 'light',
        map: {
          home: {
            body: { text: { '#111111': 'red' } },
            ghost: { fill: { '#ffffff': '#000000' } },
            card: { stroke: {} },
          },
          away: {},
        },
      },
    }
    const problems = colorSchemeProblems(bad).join('\n')
    expect(problems).toMatch(/colorScheme\.light\.text must be a lowercase #rrggbb/)
    expect(problems).toMatch(/colorScheme\.dark\.line must be/)
    expect(problems).toMatch(/colorScheme\.shown/)
    expect(problems).toMatch(/"#111111" → "red"/)
    expect(problems).toMatch(/\["ghost"\]: no such element/)
    expect(problems).toMatch(/\["card"\]\.stroke is not a kind/)
    expect(problems).toMatch(/no page "away"/)
  })

  it('every website and app template stores a well-formed scheme', { timeout: 300_000 }, () => {
    const problems = files.flatMap((f) => colorSchemeProblems(read(f)).map((p) => `${f}: ${p}`))
    expect(problems.slice(0, 20)).toEqual([])
    expect(files.length).toBeGreaterThan(3000)
  })

  it('every stored colour map is what the tool works out now', { timeout: 300_000 }, () => {
    // a template whose colours, roles or decoration changed runs bun tools/store-schemes.ts again
    const stale = files.filter((f) => {
      const t = read(f)
      return !sameScheme(t.colorScheme, storedScheme(t))
    })
    expect(stale.slice(0, 20)).toEqual([])
  })
})
