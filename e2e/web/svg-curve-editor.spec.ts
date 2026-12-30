// SPDX-License-Identifier: Apache-2.0
// The SVG editor's curve editor (docs/spec/svg-editor.md, Curve editor): a handle dragged in a
// real browser shapes the key's easing, and undo takes it back.
import { expect, test } from '@playwright/test'
import { dropFile, editor, fallbackFileApis, featureSvg, featureSvgOff } from './helpers'

test.skip(!featureSvg, featureSvgOff)

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** A ball that drops from y 20 to 140 over the first second of two, linearly. */
const project = {
  schema: 1,
  id: 'curve-fixture',
  name: 'drop',
  width: 200,
  height: 200,
  background: '#ffffff',
  fps: 10,
  duration: 2000,
  nodes: {
    ball: {
      id: 'ball',
      name: 'ball',
      visible: true,
      locked: false,
      opacity: 1,
      transform: { x: 80, y: 20, rotation: 0, scaleX: 1, scaleY: 1, anchorX: 20, anchorY: 20 },
      fill: { kind: 'solid', color: '#3276cd' },
      stroke: null,
      type: 'rect',
      width: 40,
      height: 40,
      rx: 0,
    },
  },
  rootIds: ['ball'],
  tracks: [
    {
      id: 'drop',
      nodeId: 'ball',
      property: 'y',
      keyframes: [
        { id: 'k0', time: 0, value: 20, easing: { kind: 'linear' } },
        { id: 'k1', time: 1000, value: 140, easing: { kind: 'linear' } },
      ],
    },
  ],
  bones: {},
  boneOrder: [],
  ik: [],
}

const fixture = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">' +
    '<metadata><gladoffice:svg xmlns:gladoffice="https://gladoffice.com/ns/svg/1">' +
    JSON.stringify({ format: 'glad-svg', ...project }) +
    '</gladoffice:svg></metadata>' +
    '<rect x="80" y="20" width="40" height="40" fill="#3276cd"/></svg>',
)

test("the curve editor shapes a key's easing by dragging its handle, and undo takes it back", async ({
  page,
}) => {
  await page.goto('/')
  await dropFile(page, 'drop.svg', fixture, 'image/svg+xml')
  const svg = await editor(page, 'svg')
  await svg.getByRole('radio', { name: 'Animate' }).click()
  await svg.locator('.canvas-viewport [data-node-id="ball"]').first().click()
  await svg.locator('[data-command="svg.timeline.curves"]').click()
  await expect(svg.locator('[data-command="svg.timeline.curves"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  const graph = svg.locator('.curve-editor-graph')
  await expect(graph).toBeVisible()
  await expect(svg.locator('.curve-editor-legend li')).toHaveText(['ball Position Y'])
  const path = svg.locator('.curve-editor-path')
  const linear = await path.getAttribute('d')
  const handle = svg.locator('.curve-editor-handle[data-key="k0"][data-handle="p1"]')
  const from = (await handle.boundingBox())!
  const box = (await graph.boundingBox())!

  // the first handle to the middle of the segment's time, level with the first key: an ease-in
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + 40, from.y - 10, { steps: 4 })
  await page.mouse.move(box.x + 12 + (500 / 2000) * (box.width - 24), from.y - 30, { steps: 4 })
  await page.mouse.up()
  await expect(path).not.toHaveAttribute('d', linear!)
  const eased = await path.getAttribute('d')
  const moved = (await handle.boundingBox())!
  expect(Math.abs(moved.x - from.x)).toBeGreaterThan(10)

  // the arrows nudge the focused handle; each press and the drag are undo steps
  await handle.focus()
  await page.keyboard.press('ArrowUp')
  await expect(path).not.toHaveAttribute('d', eased!)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(path).toHaveAttribute('d', eased!)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(path).toHaveAttribute('d', linear!)

  // the axis shows the track's values; F frames the keys (the first second), F again all
  await expect(svg.locator('.curve-editor-tick').first()).toBeVisible()
  const key = svg.locator('.curve-editor-key[data-key="k1"]')
  const whole = (await key.boundingBox())!.x
  await graph.focus()
  await page.keyboard.press('f')
  await expect.poll(async () => (await key.boundingBox())?.x ?? NaN).toBeGreaterThan(whole + 100)
  await page.keyboard.press('f')
  await expect
    .poll(async () => Math.round((await key.boundingBox())?.x ?? NaN))
    .toBe(Math.round(whole))

  // Curves off: the timeline's rows are back
  await svg.locator('[data-command="svg.timeline.curves"]').click()
  await expect(graph).toBeHidden()
  await expect(svg.locator('.timeline-scroll')).toBeVisible()
})
