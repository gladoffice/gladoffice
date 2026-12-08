// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// @vitest-environment jsdom
/**
 * Regression pin for the ribbon-header z-order lift (gladoffice#1767).
 *
 * .excel-header is z-index: 10, so it opens a stacking context and a ribbon
 * dropdown popover's own z-index is trapped inside it, painting under the
 * grid's float layers (the slicer stack and the watch window, both 1000 in
 * the root order). The header is therefore lifted while one of ITS OWN
 * popovers is open.
 *
 * The defect pinned here is which popover counts. html.gladoffice-popover-open
 * is toggled by every useDismissablePopover, including the Dropdown inside a
 * dialog; keying the lift on that global class lifted the whole header above
 * .dialog-backdrop (z-index: 40), un-dimming it and making it clickable over
 * an open dialog. "Dialogs always dismiss the popover first" only covers a
 * dialog opened FROM a popover, not a popover opened INSIDE a dialog. The lift
 * must key on the popover's HOST.
 *
 * jsdom applies no stylesheet and resolves no stacking context, so a
 * computed-style assertion here would be vacuous. What is assertable is the
 * real selector's match semantics, so the tests read the lift selector out of
 * styles.css and run it against DOM built by the real frame (the ribbon's
 * colour tool, the Subtotal dialog's Dropdown) rather than against class names
 * transcribed by hand — the selector is checked against what the components
 * actually emit, and html.gladoffice-popover-open is set by the real popover
 * dismissal rather than by the test.
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'

import Chrome from '../src/chrome/Chrome.svelte'
import { click, dialogCard, mountChromePart, type Mounted } from './chrome-harness'

// jsdom rewrites import.meta.url to an http URL, so resolve from cwd instead.
const stylesheet = (): string => {
  const candidates = [
    resolve(process.cwd(), 'src/renderer/styles.css'),
    resolve(process.cwd(), 'apps/sheets/src/renderer/styles.css'),
  ]
  const found = candidates.find((path) => existsSync(path))
  if (!found) throw new Error(`styles.css not found; looked in ${candidates.join(', ')}`)
  return readFileSync(found, 'utf8')
}

const css = stylesheet()

/** .excel-header's own z-index; anything but this re-orders the header. */
const BASE_HEADER_Z_INDEX = 10

/**
 * Selector text of every rule that re-z-indexes .excel-header, i.e. the lift.
 * Read from the shipped stylesheet so the assertions below run against the
 * selector as committed rather than a copy of it.
 */
function liftSelectors(): string[] {
  return [...css.matchAll(/([^{}]*\.excel-header[^{}]*)\{([^{}]*)\}/g)]
    .map((m) => ({ selector: m[1]!.trim(), body: m[2]! }))
    .filter((rule) => /z-index\s*:/.test(rule.body))
    .filter((rule) => Number(/z-index\s*:\s*(-?\d+)/.exec(rule.body)![1]) !== BASE_HEADER_Z_INDEX)
    .map((rule) => rule.selector)
}

/** True when the committed CSS would lift this element's header. */
const isLifted = (element: Element): boolean => liftSelectors().some((s) => element.matches(s))

let mounted: Mounted | null = null

afterEach(() => {
  mounted?.destroy()
  mounted = null
  document.documentElement.classList.remove('gladoffice-popover-open')
  document.body.innerHTML = ''
})

/** The real frame: the ribbon header, then the sheet body hosting dialogs. */
function frame(): Mounted {
  mounted = mountChromePart(
    Chrome,
    {},
    {
      actions: {
        pivotFields: () => [
          { colIndex: 0, label: 'A' },
          { colIndex: 1, label: 'B' },
        ],
      },
    },
  )
  return mounted
}

const header = (): Element => document.querySelector('.excel-header')!

describe('ribbon header z-order lift', () => {
  it('lifts the header for a popover hosted by the ribbon header', async () => {
    // The ribbon's colour tools open the palette inline in the header as
    // .sheets-color-pop. That popover rolls its own dismissal and never joins the
    // installPopoverDismiss refcount, so html.gladoffice-popover-open is NOT set:
    // keying the lift on that global class alone left the ribbon's colour
    // popovers trapped, which is the gap .sheets-color-pop in the selector closes.
    // MenuSelect, the shape gallery and the font boxes (.menu-select-drop) do set it.
    frame()
    click(header().querySelector('button.color-tool-caret')!)

    // the palette loads on first open
    await vi.waitFor(() => {
      flushSync()
      expect(document.querySelector('.excel-header .sheets-color-pop')).not.toBeNull()
    })
    expect(isLifted(header())).toBe(true)
  })

  it('does not lift the header for a popover hosted by a dialog', async () => {
    // The Subtotal dialog renders .dialog-backdrop (z-index: 40) in the frame and
    // hosts the dialog Dropdown; opening it sets the very same
    // html.gladoffice-popover-open class the old lift keyed on.
    const { chrome } = frame()
    chrome.run('subtotal-open')
    flushSync()
    const backdrop = await dialogCard()
    click(backdrop.querySelector('button.gs-dd-btn')!)

    const pop = document.querySelector('.gs-dd-pop')!
    expect(backdrop.contains(pop)).toBe(true)
    expect(header().contains(pop)).toBe(false)
    // Premise: the dialog's popover dismissal is what puts the global class on
    // <html>, the condition the old rule matched on.
    expect(document.documentElement.classList.contains('gladoffice-popover-open')).toBe(true)

    expect(isLifted(header())).toBe(false)
  })

  it('keeps a lift rule at all, and the base header z-index that makes it necessary', () => {
    expect(liftSelectors().length).toBeGreaterThan(0)
    const base = [...css.matchAll(/([^{}]*\.excel-header[^{}]*)\{([^{}]*)\}/g)].find((m) =>
      /z-index\s*:\s*10\s*;/.test(m[2]!),
    )
    expect(base).toBeDefined()
  })
})
