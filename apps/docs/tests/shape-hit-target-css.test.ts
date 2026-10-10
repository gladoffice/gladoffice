// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'

const css = readFileSync(join(__dirname, '../src/renderer/styles.css'), 'utf8')
// Keep the production stacking rules in the DOM test. Real layout and pointer
// hit-testing are covered by docs-shape-tab.spec.ts for both wrapping sides.
const selectors = new Set([
  '.doc-textbox-side',
  '.doc-protected.doc-protected-floating',
  '.doc-protected.doc-protected-floating.doc-protected-behind',
  '.doc-protected.doc-protected-behind .doc-textbox',
])
const style = document.createElement('style')
style.textContent = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter((match) => selectors.has(match[1].replace(/\/\*[\s\S]*?\*\//g, '').trim()))
  .map((match) => match[0])
  .join('\n')

afterEach(() => {
  style.remove()
  document.body.replaceChildren()
})

it.each(['left', 'right'])(
  'side-wrapped shapes retain float geometry above positioned paragraphs (%s)',
  (side) => {
    document.head.append(style)
    document.body.innerHTML = `
      <div class="doc-protected doc-protected-textboxes doc-protected-wrapside">
        <div class="doc-textbox-side" style="float:${side};margin:0 12px">
          <div class="doc-textbox" style="width:189px;height:113px">Shape target</div>
        </div>
      </div>
      <p style="position:relative">Body paragraph</p>`
    const carrier = getComputedStyle(document.querySelector('.doc-textbox-side')!)
    const shape = getComputedStyle(document.querySelector('.doc-textbox')!)
    const body = getComputedStyle(document.querySelector('p')!)
    expect(carrier.position).toBe('relative')
    expect(Number(carrier.zIndex)).toBeGreaterThan(Number(body.zIndex) || 0)
    expect(carrier.cssFloat).toBe(side)
    expect(carrier.margin).toBe('0px 12px')
    expect(carrier.pointerEvents).toBe('auto')
    expect([shape.width, shape.height]).toEqual(['189px', '113px'])
    for (const offset of ['top', 'left', 'right', 'bottom'] as const) {
      expect(['', 'auto']).toContain(carrier[offset])
    }
    expect(body.position).toBe('relative')
    expect(body.pointerEvents).toBe('auto')
  },
)

it('side-wrap stacking leaves ordinary body and front/behind wrappers unchanged', () => {
  document.head.append(style)
  document.body.innerHTML = `
    <div class="doc-protected doc-protected-floating"><div class="doc-textbox"></div></div>
    <div class="doc-protected doc-protected-floating doc-protected-behind"><div class="doc-textbox"></div></div>
    <p style="position:relative">Body paragraph</p>`
  const [front, behind] = [...document.querySelectorAll('.doc-protected')].map((node) =>
    getComputedStyle(node),
  )
  expect(['', 'auto']).toContain(front.zIndex)
  expect(behind.zIndex).toBe('-1')
  expect(
    getComputedStyle(document.querySelector('.doc-protected-behind .doc-textbox')!).zIndex,
  ).toBe('-1')
  expect(['', 'auto']).toContain(getComputedStyle(document.querySelector('p')!).zIndex)
})
