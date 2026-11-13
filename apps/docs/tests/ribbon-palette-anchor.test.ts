// SPDX-License-Identifier: Apache-2.0
// A colour palette opened from a Page or Table ribbon menu sits in the menu's display: contents
// panel; the ribbon layout places it under the menu's trigger, not under its own first button
// (which moved it lower again on every layout pass).
import { createRawSnippet } from 'svelte'
import { expect, it } from 'vitest'
import PageRibbonMenu from '../src/web-svelte/PageRibbonMenu.svelte'
import TableRibbonMenu from '../src/web-svelte/TableRibbonMenu.svelte'
import { panelAnchor } from '../src/web-svelte/ribbon-layout.svelte'
import { render } from './helpers/native-test-ui'

// The shape of RibbonColorPalette: a ribbon panel whose first control is its own button.
const palette = createRawSnippet(() => ({
  render: () =>
    '<div data-rb-panel="" class="gcp-palette docs-color-pop"><button type="button" class="gcp-auto">No Color</button></div>',
}))
const shared = { name: 'pagecolor', label: 'Page Color', open: true, palette: true }
const noop = () => {}

for (const [title, view] of [
  [
    'Page',
    () =>
      render(PageRibbonMenu, {
        ...shared,
        icon: 'PageColor',
        onToggle: noop,
        onClose: noop,
        children: palette,
      }),
  ],
  [
    'Table',
    () => render(TableRibbonMenu, { ...shared, onToggle: noop, onClose: noop, children: palette }),
  ],
] as const) {
  it(`a palette in a ${title} ribbon menu anchors to the menu's trigger button`, () => {
    const { container } = view()
    const trigger = container.querySelector('button[aria-haspopup], button[aria-expanded]')
    // Every panel, the palette and the menu's display: contents wrapper, opens under the trigger.
    const panels = [...container.querySelectorAll<HTMLElement>('[data-rb-panel]')]
    expect(panels.some((panel) => panel.classList.contains('gcp-palette'))).toBe(true)
    for (const panel of panels) expect(panelAnchor(panel)).toBe(trigger)
  })
}
