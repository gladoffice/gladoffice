// SPDX-License-Identifier: Apache-2.0
import type { Locator } from '@playwright/test'
import { measure, type EditorRoot } from '../helpers'
import { drag, still, type At, type Session } from './session'

const canvas = (root: EditorRoot) => root.getByRole('img', { name: /artboard/ })
const layers = (root: EditorRoot) => canvas(root).locator('[data-node-id]')
const command = (root: EditorRoot, name: string) => root.locator(`[data-command="svg.${name}"]`)

/** A point of the artboard. */
async function spot({ root, pick }: At) {
  const box = await measure(canvas(root))
  return [box.x + 20 + pick(box.width - 40), box.y + 20 + pick(box.height - 40)] as const
}
/** The middle of one layer, pressed; undefined on an empty artboard. */
async function choose(at: At) {
  await at.page.keyboard.press('Escape')
  const all = layers(at.root)
  const count = await all.count()
  if (!count) return undefined
  const box = await all.nth(at.pick(count)).boundingBox()
  if (!box) return undefined
  const middle = [box.x + box.width / 2, box.y + box.height / 2] as const
  await at.page.mouse.click(...middle)
  return middle
}
const key =
  (keys: string[], times = 1) =>
  async (at: At) => {
    if (!(await choose(at))) return
    const pressed = keys[at.pick(keys.length)]!
    for (let i = 0; i < times; i++) await at.page.keyboard.press(pressed)
  }
const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']

export const svg: Session = {
  kind: 'svg',
  name: 'session.svg',
  bytes: () =>
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600">\n' +
        '  <circle cx="160" cy="160" r="60" fill="#3276cd"/>\n' +
        '  <path d="M300 300 L420 260 L460 400 Z" fill="#e0a030"/>\n' +
        '</svg>\n',
    ),
  // a drawing with keyframes opens in Animate
  async ready(_page, root) {
    await command(root, 'mode.design').click()
    await (root as Locator).locator('.canvas-viewport').focus()
  },
  edits: {
    draw: [
      6,
      async (at) => {
        // few enough that it stays a drawing that a person would make
        if ((await layers(at.root).count()) > 25) {
          await at.page.keyboard.press('Control+a')
          await at.page.keyboard.press('Delete')
        }
        await at.page.keyboard.press(['r', 'e', 'l'][at.pick(3)]!)
        await drag(at.page, await spot(at), await spot(at))
      },
    ],
    pen: [
      2,
      async (at) => {
        await at.page.keyboard.press('p')
        for (let i = 0; i < 3; i++) await at.page.mouse.click(...(await spot(at)))
        await at.page.keyboard.press('Enter')
      },
    ],
    text: [
      2,
      async (at) => {
        await at.page.keyboard.press('t')
        await at.page.mouse.click(...(await spot(at)))
        await at.page.keyboard.type(['River', 'Stone 城市', 'Lantern été'][at.pick(3)]!)
        await at.page.keyboard.press('Enter')
      },
    ],
    nudge: [5, key([...ARROWS, ...ARROWS.map((arrow) => `Shift+${arrow}`)], 3)],
    drag: [
      5,
      async (at) => {
        const from = await choose(at)
        if (from) await drag(at.page, from, await spot(at))
      },
    ],
    size: [
      3,
      async (at) => {
        if (!(await choose(at))) return
        const handles = at.root.locator('[data-transform-handle]')
        const count = await handles.count()
        if (!count) return
        const box = await measure(handles.nth(at.pick(count)))
        const from = [box.x + box.width / 2, box.y + box.height / 2] as const
        await drag(at.page, from, [from[0] + at.pick(80) - 40, from[1] + at.pick(80) - 40])
      },
    ],
    colour: [
      3,
      async (at) => {
        if (!(await choose(at)) || !(await command(at.root, 'paint.fill').count())) return
        await command(at.root, 'paint.fill').click()
        // a line has no colour to change yet
        await at.root.locator('.paint-kind-tabs').getByText('Solid', { exact: true }).click()
        const swatches = at.root.locator('.color-swatches button')
        await swatches.first().waitFor()
        await swatches.nth(at.pick(await swatches.count())).click()
        await at.page.keyboard.press('Escape')
      },
    ],
    twice: [2, key(['Control+d'])],
    erase: [3, key(['Delete'])],
    order: [2, key(['Control+]', 'Control+[', 'Control+Shift+]'])],
    group: [
      1,
      async (at) => {
        await at.page.keyboard.press('Control+a')
        await at.page.keyboard.press(['Control+g', 'Control+Shift+g'][at.pick(2)]!)
      },
    ],
    copy: [
      2,
      async (at) => {
        await key(['Control+c'])(at)
        await at.page.keyboard.press('Control+v')
      },
    ],
    // a layer's place at the end of the animation
    animate: [
      2,
      async (at) => {
        await command(at.root, 'mode.animate').click()
        await at.root.locator('.canvas-viewport').press('End')
        await key(['Shift+ArrowLeft', 'Shift+ArrowDown'], 3)(at)
        await command(at.root, 'mode.design').click()
      },
    ],
  },
  // the drawing as designed, and at its animation's end
  async shows(_page, root) {
    const read = () =>
      canvas(root).evaluate((art) =>
        [...art.querySelectorAll('[data-node-id]')]
          .map((layer) => {
            const shape =
              layer.getAttribute('data-node-type') === 'group' ? null : layer.firstElementChild
            return [layer, ...(shape ? [shape] : [])]
              .flatMap((el) => [
                el.tagName,
                ...[...el.attributes].map((a) => `${a.name}=${a.value}`),
              ])
              .filter((word) => !/^data-node-id/.test(word))
              .concat(shape?.textContent ?? '')
              .join(' ')
          })
          .join('\n'),
      )
    const designed = await still(read)
    await command(root, 'mode.animate').click()
    await root.locator('.canvas-viewport').press('End')
    const end = await still(read)
    await command(root, 'mode.design').click()
    return `${designed}\nat the end\n${end}`
  },
}
