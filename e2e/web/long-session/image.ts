// SPDX-License-Identifier: Apache-2.0
import { expect, type Locator } from '@playwright/test'
import { writePsdUint8Array } from 'ag-psd'
import { imageToolReady, measure, nextFrame } from '../helpers'
import { fields, near } from './pixels'
import type { At, Session } from './session'

// a smaller picture opens for pixel art, with a pencil for the brush
const SIZE = { width: 480, height: 360 }
const filled = (...rgb: number[]) => ({
  ...SIZE,
  data: new Uint8ClampedArray(SIZE.width * SIZE.height * 4).map((_, i) => rgb[i % 4] ?? 255),
})
const canvas = (at: { root: At['root'] }) => at.root.locator('[data-pe-canvas]')

async function stroke(at: At) {
  const box = await measure(canvas(at))
  const point = () =>
    [box.x + 5 + at.pick(box.width - 10), box.y + 5 + at.pick(box.height - 10)] as const
  await at.page.mouse.move(...point())
  await at.page.mouse.down()
  await at.page.mouse.move(...point(), { steps: 6 })
  await at.page.mouse.up()
}
const tool = (key: string, name: string) => async (at: At) => {
  await at.page.keyboard.press(key)
  await imageToolReady(at.root as Locator, name)
  await stroke(at)
}
const layers = (at: At) => at.root.locator('[data-pe-layer]')

export const image: Session = {
  kind: 'image',
  // a file that keeps its layers when it is saved
  name: 'session.psd',
  bytes: () =>
    writePsdUint8Array({
      ...SIZE,
      children: [
        { name: 'Paper', imageData: filled(236, 233, 220) },
        { name: 'Sky', opacity: 0.5, imageData: filled(80, 130, 210) },
      ],
    }),
  async ready(page, root) {
    await expect(canvas({ root })).not.toHaveAttribute('aria-busy', 'true')
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  },
  edits: {
    brush: [10, tool('b', 'brush')],
    erase: [4, tool('e', 'eraser')],
    select: [
      2,
      async (at) => {
        await tool('m', 'selectRect')(at)
        await at.page.keyboard.press(['Delete', 'Control+i'][at.pick(2)]!)
        await at.page.keyboard.press('Control+d')
      },
    ],
    layer: [
      1,
      async (at) => {
        if ((await layers(at).count()) < 6) await at.root.locator('[data-pe-new-layer]').click()
        else {
          await layers(at).nth(at.pick(5)).click()
          await at.page.keyboard.press('Delete')
        }
      },
    ],
    choose: [
      1,
      async (at) => {
        await layers(at)
          .nth(at.pick(await layers(at).count()))
          .click()
      },
    ],
  },
  alike: near(2),
  // the picture without the selection's outline
  async shows(_page, root) {
    await expect(canvas({ root })).not.toHaveAttribute('aria-busy', 'true')
    await nextFrame(canvas({ root }))
    const pixels = await fields(canvas({ root }))
    return `${await root.locator('[data-pe-layer]').count()}-layers ${pixels}`
  },
}
