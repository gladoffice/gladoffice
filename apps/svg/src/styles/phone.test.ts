// SPDX-License-Identifier: Apache-2.0
// Phone layout (docs/spec/svg-editor.md, Look: Phone layout).
import { describe, expect, it } from 'vitest'
import { editorCss, last, split } from './testing'

const { plain, blocks } = split(editorCss())
const NARROW = '@media (max-width: 720px)'
const value = (selector: string, property: string) =>
  last(narrow().body, `.gladoffice-svg${selector}`, property)

function narrow() {
  const found = blocks.filter((block) => block.prelude === NARROW)
  expect(found).toHaveLength(1)
  return found[0]!
}

describe('phone layout', () => {
  it('below 720 px the inspector is a band under the canvas', () => {
    // before the coarse-pointer block, which stays last
    const coarse = blocks.findIndex((block) => block.prelude === '@media (pointer: coarse)')
    expect(blocks.indexOf(narrow())).toBeLessThan(coarse)

    // two columns: the tool rail and the canvas; the band and the timeline span both
    const areas = value('', 'grid-template-areas')!.match(/'[^']*'/g)
    expect(areas).toEqual(["'menu menu'", "'toolbar canvas'", "'side side'", "'timeline timeline'"])
    expect(value('', 'grid-template-columns')).toBe('var(--svg-tool-rail-width) minmax(0, 1fr)')
    expect(value('', 'grid-template-rows')).toBe('auto minmax(0, 1fr) auto auto')
    // never scrolls sideways, also after a drag
    expect(value('', 'overflow')).toBe('clip')

    // the File row wraps so the mode switch and Export stay in sight
    expect(value(' .menu-bar', 'flex-wrap')).toBe('wrap')

    // one button opens and closes the band; wider windows do not show it
    expect(last(plain, '.gladoffice-svg .side-panel-toggle', 'display')).toBe('none')
    expect(value(' .side-panel-toggle', 'display')).toBe('flex')
    expect(value(' .side-panel:not(.is-open) > :not(.side-panel-toggle)', 'display')).toBe('none')
    expect(value(' .side-panel.is-open', 'height')).toBe('40dvh')

    // the timeline fits: its transport row scrolls, no shortcut hint
    expect(value(' .timeline-shortcut-hint', 'display')).toBe('none')
    expect(value(' .timeline-transport', 'overflow-x')).toBe('auto')
  })

  it('below 720 px the timeline label column is 160 px', () => {
    expect(value('', '--svg-timeline-label-width')).toBe('160px')
  })
})
