// SPDX-License-Identifier: Apache-2.0
// Long actions in the Image editor (docs/spec/shell.md, Long actions give immediate, visible
// progress; docs/spec/image-editor.md, Patch and Select subject): the notice shows its
// progress first, then Cancel stops the action, and the picture, the selection and the undo
// history are as they were. Each test starts from a new image: no template pictures (a sparse
// build runs it).
import { expect, test, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.setTimeout(120_000)
// the cut-out's files are held back by a route, which a service worker would answer first
test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ page }) => {
  test.skip(test.info().project.name !== 'chromium', 'CPU throttling is a Chromium CDP call')
  await fallbackFileApis(page)
})

const WHITE = [255, 255, 255]
const BLACK = [0, 0, 0]

/**
 * A new image with one earlier step: a black rectangle whose middle is 160 px left of and 70 px
 * above the canvas's middle. Points are given from that middle as it was at the start.
 */
async function setup(page: Page) {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  const first = (await canvas.boundingBox())!
  const [ox, oy] = [first.width / 2, first.height / 2]
  const at = async (dx: number, dy: number) => {
    const box = (await canvas.boundingBox())!
    return [box.x + ox + dx, box.y + oy + dy] as [number, number]
  }
  const colour = (dx: number, dy: number) =>
    canvas.evaluate(
      (node, [x, y]) => {
        const c = node as HTMLCanvasElement
        const k = c.width / c.getBoundingClientRect().width
        const d = c.getContext('2d')!.getImageData(Math.floor(x! * k), Math.floor(y! * k), 1, 1).data
        return [d[0]!, d[1]!, d[2]!]
      },
      [ox + dx, oy + dy],
    )
  /** a press and a drag through the points given, the button still down */
  const drag = async (...points: [number, number][]) => {
    await page.mouse.move(...(await at(...points[0]!)))
    await page.mouse.down()
    for (const point of points.slice(1)) await page.mouse.move(...(await at(...point)), { steps: 6 })
  }
  /** a drag through the points given */
  const path = async (...points: [number, number][]) => {
    await drag(...points)
    await page.mouse.up()
  }
  /** the History panel's names up to the current state */
  const done = () =>
    root
      .locator('[data-pe-panel="history"] [data-pe-history-step]')
      .evaluateAll((rows) => rows.filter((r) => !r.classList.contains('pe-undone')).map((r) => r.textContent!.trim()))
  const choose = async (group: string, tool: string) => {
    await root.locator(`[data-pe-group="${group}"]`).click({ button: 'right' })
    await root.locator(`[data-pe-flyout-tool="${tool}"]`).click()
    await expect(root.locator('[data-pe-group][aria-pressed="true"]')).toHaveAttribute('data-pe-tool', tool)
  }
  /** the page slowed down by `rate` while `work` runs */
  const throttled = async (rate: number, work: () => Promise<void>) => {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate })
    try {
      await work()
    } finally {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }).catch(() => {})
      await cdp.detach().catch(() => {})
    }
  }

  await expect.poll(() => colour(0, 0)).toEqual(WHITE)
  await choose('shapes', 'shapeRect')
  await path([-200, -110], [-120, -30])
  await expect.poll(() => colour(-160, -70)).toEqual(BLACK)
  await expect.poll(done).toEqual(['Open', 'Rectangle'])
  return { root, colour, drag, path, done, choose, throttled }
}

test('image Patch shows a percentage and Cancel leaves the picture and its undo history unchanged', async ({
  page,
}) => {
  const { root, colour, drag, done, choose, throttled } = await setup(page)
  // the rectangle is a shape layer: merged into the picture, so the patch works on its pixels
  await root.locator('[data-pe-canvas]').focus()
  await page.keyboard.press('Control+e')
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Merge down'])
  await choose('healing', 'patch')
  // the whole picture selected, so the blend takes a while
  await root.locator('[data-pe-canvas]').focus()
  await page.keyboard.press('Control+a')
  // the blend in its worker is quick: Cancel is pressed in the page the moment a percentage
  // shows, and what happened is kept in order
  await root.locator('.pe-notice').evaluate((notice) => {
    const events: string[] = ((window as { longEvents?: string[] }).longEvents = [])
    new MutationObserver(() => {
      const text = notice.textContent ?? ''
      if (events.length || !/^Filling… \d+\s?%$/.test(text)) return
      events.push(text)
      const cancel = notice.parentElement!.querySelector<HTMLButtonElement>('[data-pe-long-cancel]')
      events.push(cancel ? 'cancel' : 'no cancel')
      cancel?.click()
    }).observe(notice, { childList: true, characterData: true, subtree: true })
  })
  const events = () => page.evaluate(() => (window as { longEvents?: string[] }).longEvents)
  // dragged inside the selection: the source is to the right; the slowdown starts once the
  // drag is done, so it slows the fill, not the pointer (coordinator decision, 2026-11-21)
  await drag([-160, -70], [40, -70], [140, -70])
  await throttled(20, async () => {
    await page.mouse.up()
    await expect.poll(events, { timeout: 30_000 }).toEqual([expect.stringMatching(/^Filling… \d+\s?%$/), 'cancel'])
    await expect(root.locator('.pe-notice')).toBeHidden()
    await expect(root.locator('[data-pe-long-cancel]')).toHaveCount(0)
  })
  // nothing patched, no step: the rectangle stays (Select all is a step of its own: the
  // selection is part of the history)
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Merge down', 'Select all'])
  await expect.poll(() => colour(-160, -70)).toEqual(BLACK)
  await page.waitForTimeout(500)
  await expect.poll(done).toEqual(['Open', 'Rectangle', 'Merge down', 'Select all'])
  await expect.poll(() => colour(-160, -70)).toEqual(BLACK)
  await expect(root.locator('.pe-notice')).toBeHidden()
})

test('image Select subject shows its step and Cancel leaves the selection and its undo history unchanged', async ({
  page,
}) => {
  // the model's files are held until the test lets them go: the search waits on them
  const held: (() => Promise<void>)[] = []
  await page.context().route('**/cutout/**', (route) => {
    held.push(() => route.fulfill({ status: 404, body: '' }))
  })
  const { root, done, choose, throttled } = await setup(page)
  // no selection to start with: the fill has nothing to fill
  await root.locator('[data-pe-select-menu]').click()
  await expect(root.locator('[data-pe-menu-fill]')).toBeDisabled()
  await page.keyboard.press('Escape')
  await choose('select', 'quickSelect')
  const notice = root.locator('.pe-notice')
  await throttled(4, async () => {
    await root.locator('[data-pe-options] [data-pe-select-subject]').click()
    await expect(notice).toHaveText('Finding the subject…')
    await expect.poll(() => held.length, { timeout: 30_000 }).toBeGreaterThan(0)
    await root.locator('[data-pe-long-cancel]').click()
    await expect(notice).toBeHidden()
    await expect(root.locator('[data-pe-long-cancel]')).toHaveCount(0)
  })
  // the files arrive (as a failure) after the cancel: nothing answers, nothing shows
  for (const answer of held.splice(0)) await answer().catch(() => {})
  await page.waitForTimeout(500)
  await expect(notice).toBeHidden()
  await expect(root.locator('[data-pe-options] [data-pe-select-subject]')).toBeEnabled()
  await expect.poll(done).toEqual(['Open', 'Rectangle'])
  // still no selection
  await root.locator('[data-pe-select-menu]').click()
  await expect(root.locator('[data-pe-menu-fill]')).toBeDisabled()
})
