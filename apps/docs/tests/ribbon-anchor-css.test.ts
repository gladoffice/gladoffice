// SPDX-License-Identifier: Apache-2.0
// The Docs ribbon menus use anchor positioning only where the browser has it
// (docs/spec/quality.md, Web platform): elsewhere they stay fixed and the ribbon layout
// places them under their trigger by script (positionPanels, ribbon-layout.svelte.ts).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import RibbonColorPalette from '../src/web-svelte/RibbonColorPalette.svelte'
import { render } from './helpers/native-test-ui'

const GATE = '@supports (top: anchor(bottom))'
const MENUS = [
  '.color-palette',
  '.docs-color-pop',
  '.spacing-menu',
  '.cover-gallery',
  '.table-picker',
  '.symbol-palette',
  '.shape-palette',
  '.wordart-palette',
  '.dropcap-menu',
  '.equation-gallery',
  '.layout-menu',
  '.style-gallery-menu',
]

/** The stylesheet split into what is inside the anchor gate and what is outside it (comments dropped). */
function split(css: string): { gated: string; plain: string } {
  let gated = ''
  let plain = ''
  let at = 0
  for (let start = css.indexOf(GATE); start >= 0; start = css.indexOf(GATE, at)) {
    plain += css.slice(at, start)
    let depth = 0
    let end = css.indexOf('{', start)
    do {
      if (css[end] === '{') depth++
      else if (css[end] === '}') depth--
      end++
    } while (depth > 0)
    gated += css.slice(start, end)
    at = end
  }
  return { gated, plain: (plain + css.slice(at)).replace(/\/\*[\s\S]*?\*\//g, '') }
}

/** The declarations of `selector`'s own rule outside the gate. */
function plainRule(plain: string, selector: string): string {
  const match = new RegExp(`(?:^|\\})\\s*${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`).exec(
    plain,
  )
  return match?.[1] ?? ''
}

it('the Docs ribbon menus use anchor positioning only inside @supports and stay fixed outside it', () => {
  const css = readFileSync(resolve(__dirname, '../src/renderer/styles.css'), 'utf8')
  const { gated, plain } = split(css)
  expect(plain).not.toMatch(
    /anchor\(|position-anchor|position-try|position-visibility|anchor-size\(|position-area/,
  )
  for (const selector of MENUS) {
    expect(gated, selector).toContain(selector)
    expect(plainRule(plain, selector), selector).toMatch(/position:\s*fixed/)
  }
})

it('the ribbon colour palette is itself a ribbon panel, so the ribbon layout places it', () => {
  const view = render(RibbonColorPalette, {
    current: null,
    noneLabel: 'Automatic',
    onPick: () => {},
    lang: 'en',
  })
  const panel = view.container.querySelector('[data-rb-panel]')
  expect(panel?.classList.contains('docs-color-pop')).toBe(true)
  void view.unmount()
})
