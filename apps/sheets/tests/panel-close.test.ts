// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The close buttons of the floating panels (editors.md, Sheets chrome, Floating panels):
// each one runs its controller action, and the panel host drops the panel once the
// controller's state says so. The actions here do what chrome-actions.ts does:
// closeWatch clears the watch list (setWatchOpen(false)), closeChartPanel clears the chart
// panel (setChartDialog(null)), closeFindReplace ends Univer's find session
// (FindReplaceController.closePanel, which hides the service).
import { flushSync } from 'svelte'
import { BehaviorSubject } from 'rxjs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createInitFindReplaceState, type IFindReplaceState } from '@univerjs/find-replace'
import type { ChartVisualState } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import Panels from '../src/chrome/panels/Panels.svelte'
import type { ChromeSnapshot } from '../src/chrome/types'
import { click, mountChromePart, type Mounted } from './chrome-harness'

let mounted: Mounted | null = null
afterEach(() => {
  mounted?.destroy()
  mounted = null
  document.body.innerHTML = ''
})

/** Mounts the panel host; `close` patches the snapshot as the controller's close does. */
function host(snapshot: Partial<ChromeSnapshot>, actions: Record<string, unknown> = {}) {
  const patch = (next: Partial<ChromeSnapshot>) => () => {
    mounted!.chrome.publish({ ...mounted!.chrome.snapshot, ...next })
    flushSync()
  }
  const spies = {
    closeWatch: vi.fn(patch({ watchCells: null })),
    closeChartPanel: vi.fn(patch({ chartPanel: null })),
  }
  mounted = mountChromePart(
    Panels,
    {},
    { snapshot, actions: { resolveWatch: () => null, focusGrid: () => {}, ...spies, ...actions } },
  )
  return spies
}

const chart: ChartVisualState = {
  chartTypes: ['barChart'],
  title: 'Sales',
  series: [{ name: 'North', categories: ['Q1'], values: [1], valuesRef: 'Sheet1!$B$2' }],
}

/** Univer's find service, as far as the panel reads it. */
function findService() {
  let revealed = true
  const state$ = new BehaviorSubject<IFindReplaceState>({
    ...createInitFindReplaceState(),
    revealed: true,
  })
  return {
    state$,
    currentMatch$: new BehaviorSubject(null),
    replaceables$: new BehaviorSubject([]),
    get revealed() {
      return revealed
    },
    replaceRevealed: false,
    hide() {
      revealed = false
      state$.next({ ...state$.value, revealed: false })
    },
  }
}

describe('panel close buttons', () => {
  it('the Watch Window close button closes the Watch Window', async () => {
    const spies = host({ watchCells: [] })
    const panel = await vi.waitFor(() => {
      const found = mounted!.target.querySelector('.watch-window')
      if (!found) throw new Error('not loaded yet')
      return found
    }, 15_000)
    click(panel.querySelector('[data-command="panel.closeWatch"]')!)
    expect(spies.closeWatch).toHaveBeenCalledTimes(1)
    expect(mounted!.target.querySelector('.watch-window')).toBeNull()
  })

  it('the chart Format pane close button closes the pane', async () => {
    const spies = host({
      chartPanel: { kind: 'format', chart, element: null, supported: true },
    })
    const pane = await vi.waitFor(() => {
      const found = mounted!.target.querySelector('.chart-format-pane')
      if (!found) throw new Error('not loaded yet')
      return found
    }, 15_000)
    click(pane.querySelector('[data-command="panel.closeChartPanel"]')!)
    expect(spies.closeChartPanel).toHaveBeenCalledTimes(1)
    expect(mounted!.target.querySelector('.chart-format-pane')).toBeNull()
  })

  it('Select Data Cancel closes the Select Data dialog', async () => {
    const spies = host({
      chartPanel: { kind: 'select-data', chart, element: null, supported: true },
    })
    const card = await vi.waitFor(() => {
      const found = mounted!.target.querySelector<HTMLElement>('[role="dialog"]')
      if (!found?.querySelector('[data-command]')) throw new Error('not loaded yet')
      return found
    }, 15_000)
    click(card.querySelector('[data-command="panel.closeChartPanel"]')!)
    expect(spies.closeChartPanel).toHaveBeenCalledTimes(1)
    expect(mounted!.target.querySelector('[role="dialog"]')).toBeNull()
  })

  it('both Find and Replace close buttons end the find session and hide the panel', async () => {
    for (const which of ['header', 'footer'] as const) {
      const service = findService()
      const closeFindReplace = vi.fn(() => {
        service.hide()
        flushSync()
      })
      host(
        { findReplace: service as never },
        { closeFindReplace, registerFindContainer: () => () => {} },
      )
      const panel = await vi.waitFor(() => {
        const found = mounted!.target.querySelector('.find-replace-panel')
        if (!found) throw new Error('not loaded yet')
        return found
      }, 15_000)
      const buttons = panel.querySelectorAll('[data-command="panel.closeFindReplace"]')
      expect(buttons).toHaveLength(2)
      click(buttons[which === 'header' ? 0 : 1]!)
      expect(closeFindReplace).toHaveBeenCalledTimes(1)
      expect(mounted!.target.querySelector('.find-replace-panel')).toBeNull()
      mounted!.destroy()
      mounted = null
    }
  })
})
