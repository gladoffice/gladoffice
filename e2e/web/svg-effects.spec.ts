// SPDX-License-Identifier: Apache-2.0
// SVG Vector effects (docs/spec/svg-effects.md): blur and drop shadow set in Properties ›
// Effects draw on the canvas and are saved as an SVG filter (the saved file puts one element on
// each line, so the patterns allow the line breaks between them).
import { writeFile } from 'node:fs/promises'
import { expect, type Locator, test } from '@playwright/test'
import {
  dropFile,
  editor,
  fallbackFileApis,
  featureSvg,
  featureSvgOff,
  openFile,
  saveDownload,
} from './helpers'

test.skip(!featureSvg, featureSvgOff)

test.setTimeout(120_000)

const drawing = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160" viewBox="0 0 240 160">\n' +
    '  <circle id="dot" cx="60" cy="60" r="30" fill="#3276cd"/>\n' +
    '</svg>\n',
)

/** the inspector opens on Properties: pick the layers on the Layers tab, then come back */
async function selectLayers(svg: Locator, ...names: string[]) {
  await svg.getByRole('tab', { name: 'Layers' }).click()
  for (const [i, name] of names.entries())
    await svg
      .locator('.layer-row', { hasText: name })
      .click(i ? { modifiers: ['Shift'] } : undefined)
  await svg.getByRole('tab', { name: 'Properties' }).click()
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('blur and drop shadow from the Effects section show on the canvas and in the saved file', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  const path = testInfo.outputPath('effects.svg')
  await writeFile(path, drawing)
  await openFile(page, path)
  const svg = await editor(page, 'svg')
  await selectLayers(svg, 'dot')

  // SVG Vector's number fields are number inputs with the unit as a suffix (no UnitBox, TODO Beta)
  const blur = svg.getByRole('spinbutton', { name: 'Blur', exact: true })
  // a number field sends its value on Enter or when it is left
  await blur.fill('3')
  await blur.press('Enter')
  await svg.getByRole('button', { name: 'Add drop shadow' }).click()
  const offsetX = svg.getByRole('spinbutton', { name: 'Offset X' })
  await offsetX.fill('6')
  await offsetX.press('Enter')

  // the canvas draws the layer through its filter
  const shape = svg.locator('.artboard [data-node-id="dot"] [filter]')
  await expect(shape).toHaveCount(1)
  const reference = (await shape.getAttribute('filter'))!
  const filterId = /url\(#([^)]+)\)/.exec(reference)![1]
  const filter = svg.locator(`filter[id="${filterId}"]`)
  await expect(filter.locator('feGaussianBlur')).toHaveAttribute('stdDeviation', '3')
  await expect(filter.locator('feDropShadow')).toHaveAttribute('dx', '6')

  const saved = (await saveDownload(page, testInfo, 'effects-saved.svg')).bytes.toString('utf8')
  expect(saved).toMatch(
    /<filter id="filter-1"[^>]*>\s*<feGaussianBlur stdDeviation="3"\/>\s*<feDropShadow dx="6"/,
  )
  expect(saved).toContain('filter="url(#filter-1)"')
})

test('make clipping mask from the Edit menu cuts the canvas and the saved file', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  const path = testInfo.outputPath('clip.svg')
  await writeFile(
    path,
    '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160" viewBox="0 0 240 160">' +
      '<rect id="photo" width="200" height="120" fill="#e01010"/>' +
      '<circle id="lens" cx="100" cy="60" r="40" fill="#3276cd"/></svg>',
  )
  await openFile(page, path)
  const svg = await editor(page, 'svg')
  await selectLayers(svg, 'photo', 'lens')
  await svg.getByRole('button', { name: 'Edit', exact: true }).click()
  await svg.getByRole('menuitem', { name: 'Make Clipping Mask' }).click()

  // the canvas cuts the photo with the lens and does not draw the lens (the outer
  // g[clip-path] is the artboard's own clip)
  const group = svg.locator('.artboard g[clip-path] g[clip-path]')
  await expect(group).toHaveCount(1)
  await expect(group.locator('[data-node-id="photo"]')).toHaveCount(1)
  await expect(svg.locator('.artboard [data-node-id="lens"]')).toHaveCount(0)
  const clipId = /url\(#([^)]+)\)/.exec((await group.getAttribute('clip-path'))!)![1]
  await expect(svg.locator(`clipPath[id="${clipId}"] ellipse`)).toHaveCount(1)

  const saved = (await saveDownload(page, testInfo, 'clip-saved.svg')).bytes.toString('utf8')
  expect(saved).toMatch(/<clipPath id="clip-1">\s*<ellipse /)
  expect(saved).toContain('clip-path="url(#clip-1)"')
})

test('a blend mode chosen in Effects draws on the canvas and is saved', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  const path = testInfo.outputPath('blend.svg')
  await writeFile(path, drawing)
  await openFile(page, path)
  const svg = await editor(page, 'svg')
  await selectLayers(svg, 'dot')
  await svg.getByRole('combobox', { name: 'Blend mode' }).click()
  await svg.locator('[role="option"][data-value="multiply"]').click()
  const shape = svg.locator(
    '.artboard [data-node-id="dot"] ellipse, .artboard [data-node-id="dot"] circle',
  )
  await expect(shape).toHaveCSS('mix-blend-mode', 'multiply')
  const saved = (await saveDownload(page, testInfo, 'blend-saved.svg')).bytes.toString('utf8')
  expect(saved).toContain('style="mix-blend-mode:multiply"')
})

test("Simplify Path from the Edit menu removes the straight run's extra points", async ({
  page,
}, testInfo) => {
  await page.goto('/')
  const path = testInfo.outputPath('simplify.svg')
  await writeFile(
    path,
    '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160" viewBox="0 0 240 160">' +
      '<path id="zig" d="M10 10 L60 10.2 L110 10 L110 100" fill="none" stroke="#171a21"/></svg>',
  )
  await openFile(page, path)
  const svg = await editor(page, 'svg')
  await selectLayers(svg, 'zig')
  await svg.getByRole('button', { name: 'Edit', exact: true }).click()
  await svg.getByRole('menuitem', { name: 'Simplify Path' }).click()
  await expect(svg.locator('.artboard [data-node-id="zig"] path')).toHaveAttribute(
    'd',
    'M10 10 L110 10 L110 100',
  )
})

test('an arrow end chosen in Stroke draws on the canvas and is saved', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  const path = testInfo.outputPath('arrow.svg')
  await writeFile(
    path,
    '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160" viewBox="0 0 240 160">' +
      '<line id="pointer" x1="20" y1="80" x2="200" y2="80" stroke="#cc0000" stroke-width="3"/></svg>',
  )
  await openFile(page, path)
  const svg = await editor(page, 'svg')
  await selectLayers(svg, 'pointer')
  await svg.getByRole('combobox', { name: 'End marker' }).click()
  await svg.locator('[role="option"][data-value="arrow"]').click()
  const line = svg.locator('.artboard [data-node-id="pointer"] line')
  const markerId = /url\(#([^)]+)\)/.exec((await line.getAttribute('marker-end'))!)![1]
  await expect(svg.locator(`marker[id="${markerId}"] path`)).toHaveAttribute('stroke', '#cc0000')
  const saved = (await saveDownload(page, testInfo, 'arrow-saved.svg')).bytes.toString('utf8')
  expect(saved).toContain('marker-end="url(#marker-end-1)"')
  expect(saved).toContain('data-gladoffice-marker="arrow"')
})

test('make opacity mask from the Edit menu masks the canvas and the saved file', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  const path = testInfo.outputPath('mask.svg')
  await writeFile(
    path,
    '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160" viewBox="0 0 240 160">' +
      '<rect id="photo" width="200" height="120" fill="#e01010"/>' +
      '<circle id="fade" cx="100" cy="60" r="40" fill="#ffffff"/></svg>',
  )
  await openFile(page, path)
  const svg = await editor(page, 'svg')
  await selectLayers(svg, 'photo', 'fade')
  await svg.getByRole('button', { name: 'Edit', exact: true }).click()
  await svg.getByRole('menuitem', { name: 'Make Opacity Mask' }).click()

  // the photo is drawn through the mask; the mask layer only inside the <mask>
  const group = svg.locator('.artboard g[mask]')
  await expect(group).toHaveCount(1)
  await expect(group.locator('[data-node-id="photo"]')).toHaveCount(1)
  await expect(group.locator('[data-node-id="fade"]')).toHaveCount(0)
  const maskId = /url\(#([^)]+)\)/.exec((await group.getAttribute('mask'))!)![1]
  await expect(svg.locator(`mask[id="${maskId}"] [data-node-id="fade"]`)).toHaveCount(1)

  const saved = (await saveDownload(page, testInfo, 'mask-saved.svg')).bytes.toString('utf8')
  expect(saved).toMatch(/<mask id="mask-1" maskUnits="userSpaceOnUse"[^>]*>\s*<circle /)
  expect(saved).toContain('mask="url(#mask-1)"')
})

test('Offset path in the Path section offsets the selected path as one undo step', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  const path = testInfo.outputPath('offset.svg')
  await writeFile(
    path,
    '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160" viewBox="0 0 240 160">' +
      '<path id="box" d="M20 20 L120 20 L120 120 L20 120 Z" fill="#3276cd"/></svg>',
  )
  await openFile(page, path)
  const svg = await editor(page, 'svg')
  await selectLayers(svg, 'box')
  await svg.getByRole('button', { name: 'Node', exact: true }).click()
  const section = svg.locator('.path-node-section')
  const distance = section.getByLabel('Offset', { exact: true })
  await distance.fill('10')
  await distance.press('Enter')
  await section.getByRole('combobox', { name: 'Corners' }).click()
  await svg.locator('[role="option"][data-value="bevel"]').click()
  await section.locator('.path-offset-apply').click()

  // the bevelled square reaches 10 px further out on each side
  const shape = svg.locator('.artboard [data-node-id="box"] path')
  await expect(shape).toHaveAttribute('d', /(^|[^\d.])10 20(?![\d.])/)
  await expect(shape).toHaveAttribute('d', /(^|[^\d.])130 /)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(shape).toHaveAttribute('d', 'M20 20 L120 20 L120 120 L20 120 Z')
})

test('a label of Properties stands beside its field, in a language with longer words too', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('gladoffice.ui.language', 'ar'))
  await page.goto('/')
  const rectangle = String(drawing).replace(/<circle.*>/, '<rect width="90" height="60"/>')
  await dropFile(page, 'labels.svg', Buffer.from(rectangle), 'image/svg+xml')
  const svg = await editor(page, 'svg')
  await svg.locator('.artboard [data-node-id]').click()
  await expect(svg.locator('.shape-property-section')).toBeVisible()
  await svg.locator('[data-command="svg.shadow.toggle"]').click()
  await expect(svg.locator('[data-command="svg.shadow.toggle"]')).toHaveClass(/is-on/)
  /** the fields with a label under them, or without room for their number */
  const covered = () =>
    svg.locator('.property-field').evaluateAll((fields) =>
      fields.flatMap((field) => {
        const label = field.querySelector('span')!.getBoundingClientRect()
        const input = field.querySelector('input')!.getBoundingClientRect()
        return (label.left < input.right && input.left < label.right) || input.width < 50
          ? [field.textContent]
          : []
      }),
    )
  await expect.poll(covered).toEqual([])
})
