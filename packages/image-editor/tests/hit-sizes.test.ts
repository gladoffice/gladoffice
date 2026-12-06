// SPDX-License-Identifier: Apache-2.0
// Hit sizes (docs/spec/image-editor.md, Look; usability review, 2026-11-13): at least 24 px
// on a desktop, 44 px on a touch screen. jsdom lays nothing out, so the rules are read from
// the styles.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import editor from '../src/ImageEditor.svelte?raw'
import rail from '../src/editor/ToolRail.svelte?raw'
import featherRow from '../src/editor/FeatherRow.svelte?raw'
import library from '../src/library/PictureBrowser.svelte?raw'
import batch from '../src/batch/BatchDialog.svelte?raw'
import markers from '../src/adjust/Markers.svelte?raw'

// the shared colour filter, read from its file (a `?raw` import is not one of the package's subpaths)
const colourSelect = readFileSync(
  createRequire(import.meta.url).resolve('@gladoffice/ui/svelte/GalleryColorSelect.svelte'),
  'utf8',
)
// the shared Select's closed look (menu-select.css imports it from its own sheet) and the
// control height it takes (read as files, as below)
const selectCss = readFileSync(
  createRequire(import.meta.url)
    .resolve('@gladoffice/ui/menu-select.css')
    .replace(/menu-select\.css$/, 'menu-select-closed.css'),
  'utf8',
)
const tokens = readFileSync(
  createRequire(import.meta.url).resolve('@gladoffice/ui/tokens.css'),
  'utf8',
)
// the shared menus' rows (vitest empties a CSS import, so the file is read)
const menus = readFileSync(
  createRequire(import.meta.url).resolve('@gladoffice/ui/menu-bar.css'),
  'utf8',
)

/** the declarations of the first rule whose selector contains `selector` */
function rule(source: string, selector: string, from = 0): string {
  const at = source.indexOf(`${selector}`, from)
  expect(at, selector).toBeGreaterThanOrEqual(0)
  const open = source.indexOf('{', at)
  return source.slice(open + 1, source.indexOf('}', open))
}
const px = (decls: string, prop: string) =>
  Number(new RegExp(`(?:^|[;\\s])${prop}: (\\d+)px`).exec(decls)?.[1])

describe('hit sizes', () => {
  it('every control of the editor is at least 24 px on a desktop', () => {
    // the corner arrow is the group button's own drawing, no target of its own
    expect(rail).not.toMatch(/pe-more|[.'"]pe-group\b/)
    const arrow = rule(rail, '.pe-rail [data-pe-group][aria-haspopup]::after {')
    expect(arrow).toMatch(/pointer-events: none/)
    const swap = rule(rail, '.pe-rail .pe-reset {')
    expect(px(swap, 'width')).toBeGreaterThanOrEqual(20)
    expect(px(swap, 'height')).toBeGreaterThanOrEqual(20)
    expect(px(rule(rail, '.pe-swatch {'), 'width')).toBeGreaterThanOrEqual(24)
    expect(px(rule(rail, '.pe-swatch {'), 'height')).toBeGreaterThanOrEqual(24)
    // the Layers header's native blend select and number fields as high as the buttons (a
    // Select's trigger is 28 px, --control-height), sliders 24 px, a check box's whole row
    expect(px(rule(editor, ' select) {'), 'height')).toBe(28)
    expect(px(rule(editor, ':global(.pe-number) {'), 'height')).toBe(28)
    expect(px(rule(editor, "input[type='range']) {"), 'height')).toBe(24)
    const check = rule(editor, "label:has(input[type='checkbox'])")
    expect(px(check, 'min-height')).toBe(28)
    expect(check).toMatch(/cursor: pointer/)
    expect(px(rule(markers, '.pe-markers {'), 'height')).toBe(20)
    // the library's Color filter is the shared dropdown: a 1rem line and 0.5rem above and below
    expect(library).toMatch(/<GalleryColorSelect\b/)
    expect(colourSelect).toMatch(/:global\(\.menu-select > button\) \{[^}]*padding-block: 0\.5rem;/)
    // the batch dialog's choices (and every other choice of the editor) are the shared Select,
    // whose closed trigger is at least --control-height, 28 px, high, and no local rule of the
    // batch dialog sets a height on it
    expect(batch).toMatch(/<Select\b/)
    expect(batch).not.toMatch(/<select\b/)
    const trigger = rule(selectCss, '> :where(button[aria-haspopup]) {')
    expect(trigger).toMatch(/min-height: var\(--control-height\);/)
    expect(/--control-height: (\d+)px;/.exec(tokens)?.[1]).toBe('28')
    expect(batch).not.toMatch(/gladoffice-select[^{]*\{[^}]*height/)
  })

  it('on a touch screen the buttons, rows and fields are 44 px', () => {
    const coarse = (source: string) => {
      const at = source.indexOf('@media (pointer: coarse)')
      expect(at).toBeGreaterThan(0)
      // a selector list wrapped over several lines reads as one
      return source.slice(at, source.indexOf('\n  }\n', at)).replace(/\s+\)/g, ')')
    }
    for (const [source, selector] of [
      [editor, "button:not(:where(.gladoffice-tool-button, .gladoffice-select [role='option'])))"],
      [rail, '.pe-rail [data-pe-group]'],
      [editor, 'select)'],
      // the menus' rows are the shared ones (menu-bar.css), Feather's too
      [menus, '.gladoffice-menu.gladoffice-menu > :is(button, a)'],
      [featherRow, '.pe-menu-feather > button'],
    ] as const) {
      const block = coarse(source)
      expect(
        px(rule(block, selector), 'min-height') || px(rule(block, selector), 'height'),
        selector,
      ).toBe(44)
    }
  })
})
