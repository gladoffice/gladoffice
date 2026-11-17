// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Ctrl+Shift+U (formula-bar-toggle) clicks the fold arrow of Univer's formula bar. The
// arrow has no data attribute, role or label; its only stable mark is the icon it holds
// (@univerjs/icons renders `univerjs-icon-dropdown-icon`, used nowhere else in
// sheets-ui), so the command finds it by that component class, not by utility classes.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runChromeCommand } from '../src/chrome/commands'
import { EMPTY_SNAPSHOT } from '../src/chrome/types'

afterEach(() => {
  document.body.innerHTML = ''
})

/** The formula bar as @univerjs/sheets-ui renders it, reduced; the name box gets a
 *  same-class decoy so a utility-class selector would hit the wrong element. */
function formulaBar(arrowClasses: string): HTMLElement {
  const bar = document.body.appendChild(document.createElement('div'))
  bar.dataset.uComp = 'formula-bar'
  bar.innerHTML = `
    <div class="univer-relative univer-box-border univer-h-full univer-w-[100px]">
      <div class="univer-flex univer-cursor-pointer univer-w-5">
        <svg class="univerjs-icon univerjs-icon-more-down-icon"></svg>
      </div>
    </div>
    <div class="univer-flex univer-size-full">
      <div class="univer-flex univer-w-full univer-flex-1"></div>
      <div class="${arrowClasses}">
        <svg class="univerjs-icon univerjs-icon-dropdown-icon"><path></path></svg>
      </div>
    </div>`
  return bar
}

const host = () => ({
  snapshot: EMPTY_SNAPSHOT,
  actions: {
    pivotEditSeed: () => null,
    refreshPivot: () => null,
    command: () => {},
    runAiPreset: () => {},
  },
  t: (key: string) => key,
  openDialog: () => {},
})

describe('formula-bar-toggle', () => {
  it('clicks the formula bar fold arrow, found by its dropdown icon', () => {
    const bar = formulaBar(
      'univer-flex univer-h-full univer-w-5 univer-cursor-pointer univer-items-center',
    )
    const arrow = bar.querySelector('.univerjs-icon-dropdown-icon')!.parentElement!
    const name = bar.querySelector('.univerjs-icon-more-down-icon')!.parentElement!
    const onArrow = vi.fn()
    const onName = vi.fn()
    arrow.addEventListener('click', onArrow)
    name.addEventListener('click', onName)
    expect(runChromeCommand('formula-bar-toggle', host() as never)).toBe(true)
    expect(onArrow).toHaveBeenCalledTimes(1)
    expect(onName).not.toHaveBeenCalled()
  })

  it('still finds the arrow when Univer changes its utility classes', () => {
    const bar = formulaBar('univer-flex univer-h-full univer-w-6 hover:univer-bg-gray-100')
    const arrow = bar.querySelector('.univerjs-icon-dropdown-icon')!.parentElement!
    const onArrow = vi.fn()
    arrow.addEventListener('click', onArrow)
    runChromeCommand('formula-bar-toggle', host() as never)
    expect(onArrow).toHaveBeenCalledTimes(1)
  })

  it('does nothing without a formula bar', () => {
    expect(runChromeCommand('formula-bar-toggle', host() as never)).toBe(true)
  })
})
