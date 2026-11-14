// SPDX-License-Identifier: Apache-2.0
import { compile } from 'svelte/compiler'
import { beforeAll, describe, expect, it } from 'vitest'
import { convertComponent } from './component.mjs'
import { loadApp } from './oracle.mjs'
import { cleanShadow, foldCalc, substitute } from './values.mjs'

let artboard
let pdf
beforeAll(async () => {
  ;[artboard, pdf] = await Promise.all([loadApp('artboard'), loadApp('pdf')])
})

/** convert a component and compile the result (Svelte must accept it, without warnings) */
function convert(oracle, markup, options = {}) {
  const file = `${oracle.app.src}/components/Probe.svelte`
  const result = convertComponent(oracle, markup, { file, globalClasses: new Set(), ...options })
  const compiled = compile(result.output, { filename: 'Probe.svelte' })
  const warnings = compiled.warnings.map((w) => w.code)
  const style = /<style>([\s\S]*)<\/style>/.exec(result.output)?.[1] ?? ''
  return { ...result, style, warnings, categories: result.report.map((r) => r.category) }
}

/** the declarations of the first rule whose selector is exactly `selector` */
function rule(style, selector) {
  const at = style.indexOf(`${selector} {`)
  if (at < 0) return null
  const body = style.slice(at + selector.length + 2, style.indexOf('}', at))
  return Object.fromEntries(
    body
      .split(';')
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d) => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()]),
  )
}

describe('values', () => {
  it('folds exact calc() and keeps the others', () => {
    expect(foldCalc('calc(0.25rem * 2.5)')).toBe('0.625rem')
    expect(foldCalc('calc(calc(1 / 2 * 100%) * -1)')).toBe('-50%')
    expect(foldCalc('calc(1.25 / 0.875)')).toBe('calc(1.25 / 0.875)')
    expect(foldCalc('min(360px, calc(100% - 24px))')).toBe('min(360px, calc(100% - 24px))')
  })
  it('substitutes var() with fallbacks, empty fallbacks and invalid values', () => {
    const vars = { '--a': { value: '1px' }, '--none': { invalid: true } }
    const look = (n) => vars[n]
    expect(substitute('var(--none,) 0 0 var(--a)', look)).toBe('0 0 1px')
    expect(substitute('var(--none, red)', look)).toBe('red')
    expect(substitute('var(--none)', look)).toBeNull()
    expect(substitute('var(--kept, var(--a))', look)).toBe('var(--kept, 1px)')
  })
  it('drops the transparent placeholder shadows', () => {
    expect(cleanShadow('0 0 #0000, 0 0 0 2px red, 0 0 0 0px #fff')).toBe('0 0 0 2px red')
    expect(cleanShadow('0 0 #0000, 0 0 #0000')).toBe('none')
  })
})

describe('artboard', () => {
  it('spacing, sizes and text', () => {
    const { style, warnings } = convert(
      artboard,
      '<div class="p-2 px-2.5 -mt-1 size-4 text-sm"></div>',
    )
    expect(warnings).toEqual([])
    expect(rule(style, '.probe')).toEqual({
      'margin-top': '-0.25rem',
      width: '1rem',
      height: '1rem',
      padding: '0.5rem',
      'padding-inline': '0.625rem',
      'font-size': '0.875rem',
      'line-height': 'calc(1.25 / 0.875)',
    })
  })

  it('colours with alpha keep the theme variable', () => {
    const { style } = convert(artboard, '<div class="bg-ink-500/40 text-brand-600"></div>')
    expect(rule(style, '.probe')).toEqual({
      'background-color': 'color-mix(in oklab, var(--color-ink-500) 40%, transparent)',
      color: 'var(--color-brand-600)',
    })
  })

  it('composes shadows and rings per state, in Tailwind order', () => {
    const { style } = convert(
      artboard,
      '<button class="shadow-sm ring-brand-500 focus-visible:ring-2">x</button>',
    )
    expect(rule(style, '.probe')['box-shadow']).toBe(
      '0 1px 3px 0 var(--ab-black-10), 0 1px 2px -1px var(--ab-black-10)',
    )
    expect(rule(style, '.probe:focus-visible')['box-shadow']).toBe(
      '0 0 0 2px var(--color-brand-500), 0 1px 3px 0 var(--ab-black-10), 0 1px 2px -1px var(--ab-black-10)',
    )
  })

  it('hover, focus, disabled and group-hover', () => {
    const { style, warnings } = convert(
      artboard,
      `<div class="group"><button class="text-ink-700 hover:bg-ink-50 focus:outline-none disabled:pointer-events-none group-hover:text-brand-600">x</button></div>`,
    )
    expect(warnings).toEqual([])
    expect(style).toMatch(/@media \(hover: hover\) \{[^@]*\.button:hover \{\s*background-color: var\(--color-ink-50\);/)
    expect(rule(style, '.button:focus')).toEqual({ 'outline-style': 'none' })
    expect(rule(style, '.button:disabled')).toEqual({ 'pointer-events': 'none' })
    expect(rule(style, '.button:is(:global(:where(.group):hover *))')).toEqual({
      color: 'var(--color-brand-600)',
    })
  })

  it('responsive variants use Tailwind’s media queries', () => {
    const { style } = convert(artboard, '<div class="hidden sm:flex max-sm:p-1"></div>')
    expect(style).toMatch(/@media \(width >= 40rem\) \{\s*\.probe \{\s*display: flex;/)
    expect(style).toMatch(/@media \(width < 40rem\) \{\s*\.probe \{\s*padding: 0.25rem;/)
  })

  it('space-x targets the children with zero specificity', () => {
    const { style, warnings } = convert(artboard, '<div class="flex space-x-2"><i></i><i></i></div>')
    expect(warnings).toEqual([])
    expect(rule(style, ':where(.probe > :global(:not(:last-child)))')).toEqual({
      'margin-inline-start': '0',
      'margin-inline-end': '0.5rem',
    })
  })

  it('conflicting groups on one element keep Tailwind’s winner and are reported', () => {
    const r = convert(
      artboard,
      `<script>let { active } = $props()</script><button class="text-ink-700 {active ? 'text-brand-600' : ''}">x</button>`,
    )
    expect(r.warnings).toEqual([])
    // Tailwind sorts text-brand-600 before text-ink-700: ink wins even when active
    expect(rule(r.style, '.active')).toEqual({ color: 'var(--color-brand-600)' })
    expect(rule(r.style, '.probe.active')).toEqual({ color: 'var(--color-ink-700)' })
    expect(r.categories).toContain('conflict')
  })

  it('reports a class passed to a child component and leaves it', () => {
    const r = convert(
      artboard,
      `<script>import Icon from './Icon.svelte'</script><span class="flex"><Icon class="size-4" /></span>`,
    )
    expect(r.categories).toContain('child-class')
    expect(r.output).toContain('<Icon class="size-4" />')
  })

  it('arbitrary values and properties', () => {
    const { style } = convert(
      artboard,
      '<div class="w-[min(360px,calc(100%-24px))] [overflow-wrap:anywhere]"></div>',
    )
    expect(rule(style, '.probe')).toEqual({
      width: 'min(360px, calc(100% - 24px))',
      'overflow-wrap': 'anywhere',
    })
  })

  it('truncate, sr-only and animate-spin', () => {
    const { style } = convert(artboard, '<p class="truncate"></p><span class="sr-only animate-spin"></span>')
    expect(rule(style, '.text')).toEqual({
      overflow: 'hidden',
      'text-overflow': 'ellipsis',
      'white-space': 'nowrap',
    })
    const spin = rule(style, '.spinner')
    expect(spin.animation).toBe('ab-spin 1s linear infinite')
    expect(spin['clip-path']).toBe('inset(50%)')
    expect(spin.position).toBe('absolute')
  })

  it('names constants by their identifier and rewrites them', () => {
    const r = convert(
      artboard,
      `<script>const GHOST_BTN = 'h-8 px-2 hover:bg-ink-50'</script><button class={GHOST_BTN}>a</button><button class={GHOST_BTN}>b</button>`,
    )
    expect(r.output).toContain("const GHOST_BTN = 'ghost-btn'")
    expect(rule(r.style, '.ghost-btn')).toEqual({ height: '2rem', 'padding-inline': '0.5rem' })
  })

  it('reports opacity on a control (the shared disabled look)', () => {
    const r = convert(artboard, '<button class="opacity-50">x</button>')
    expect(r.categories).toContain('disabled-opacity')
  })
})

describe('pdf', () => {
  it('maps the palette to the suite tokens, and keeps tokens.css sizes', () => {
    const { style } = convert(
      pdf,
      '<div class="rounded-lg bg-white/40 text-sm text-slate-700 border-blue-500"></div>',
    )
    expect(rule(style, '.probe')).toEqual({
      'border-radius': 'var(--radius-lg)',
      'border-color': 'var(--accent)',
      'background-color': 'color-mix(in oklab, var(--surface) 40%, transparent)',
      'font-size': 'var(--text-sm)',
      'line-height': 'calc(1.25 / 0.875)',
      color: 'var(--text)',
    })
  })

  it('keeps the real colours on paper', () => {
    const { style } = convert(
      pdf,
      '<div class="pdf-paper bg-white"><span class="text-slate-400"></span></div>',
    )
    expect(rule(style, '.pdf-paper')).toEqual({ 'background-color': 'var(--paper-white)' })
    expect(rule(style, '.text')).toEqual({ color: 'var(--paper-slate-400)' })
  })

  it('animate-spin names the global spin keyframes', () => {
    const { style } = convert(pdf, '<div><span class="animate-spin"></span></div>')
    expect(rule(style, '.spinner')).toEqual({ animation: 'spin 1s linear infinite' })
  })

  it('reports a hand-written rule that won over the utilities before', () => {
    const r = convert(
      pdf,
      '<button class="px-2">x</button><style>\n  button {\n    padding: 0;\n  }\n</style>',
    )
    expect(r.categories).toContain('overlap')
    // the plain rules go before the hand-written ones
    expect(r.style.indexOf('.button {')).toBeLessThan(r.style.indexOf('button {\n    padding: 0'))
  })
})
