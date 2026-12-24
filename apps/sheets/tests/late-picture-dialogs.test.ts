// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// An equation or an icon cancelled while it is drawn is not inserted (docs/spec/quality.md,
// Late results).
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Dialogs from '../src/chrome/dialogs/Dialogs.svelte'
import { click, dialogCard, mountChromePart, type Mounted } from './chrome-harness'

let mounted: Mounted | undefined
/** the pictures being drawn: each arrives when the test says */
let drawn: (() => void)[] = []
beforeEach(() => {
  drawn = []
  vi.stubGlobal(
    'Image',
    class {
      onload: (() => void) | null = null
      set src(_: string) {
        drawn.push(() => this.onload?.())
      }
    },
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage() {},
    scale() {},
  } as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:,drawn')
})
afterEach(() => {
  mounted?.destroy()
  mounted = undefined
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each(['equation', 'icons'] as const)(
  'a cancelled %s is not inserted when its picture arrives',
  async (kind) => {
    const insert = vi.fn()
    mounted = mountChromePart(
      Dialogs,
      {},
      { actions: { insertIcon: insert, insertEquation: insert, focusGrid: () => {} } },
    )
    const start = async () => {
      mounted!.chrome.openDialog({ kind })
      flushSync()
      const card = await dialogCard(mounted!.target)
      const n = drawn.length
      if (kind === 'equation') {
        const field = card.querySelector<HTMLInputElement>('input')!
        field.value = 'a^2'
        field.dispatchEvent(new Event('input', { bubbles: true }))
        flushSync()
        field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      } else click(card.querySelector('.icons-grid button')!)
      await vi.waitFor(() => expect(drawn.length).toBeGreaterThan(n))
    }
    await start()
    mounted.chrome.closeDialog()
    flushSync()
    drawn.at(-1)!()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(insert).not.toHaveBeenCalled()
    // left open, it is inserted
    await start()
    drawn.at(-1)!()
    await vi.waitFor(() => expect(insert).toHaveBeenCalledTimes(1))
  },
  60_000,
)
