// SPDX-License-Identifier: Apache-2.0
// One dialog frame (docs/spec/shell.md, UI consistency › One dialog frame) in the editors the
// page mounts: a dialog each of Image, Audio, SVG and Music. Radius 10 px, a 1 px border,
// 20 px padding, the title 15 px at weight 600, a 28 px close button at the inline end, the
// actions at the end with the primary last, filled with the kind colour.
import { resolve } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { writeWav } from '../../packages/audio-core/src/wav'
import { editor, fallbackFileApis, featureSvg, featureSvgOff, openFile, repoRoot } from './helpers'

test.setTimeout(180_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

interface Frame {
  radius: string
  border: string
  padding: string
  titleSize: string
  titleWeight: string
  /** the close button: its size, and the gap from its edge to the dialog's inline end */
  close: { width: number; height: number; gap: number } | null
  /** the buttons of the actions row, in DOM order, and the last one's gap from the inline end */
  buttons: { text: string; primary: boolean; height: number; radius: string }[]
  lastGap: number
  /** the primary's fill at rest and with the pointer over it, and the kind colours it should take */
  fill: string
  kind: string
  hoverKind: string
  inside: boolean
}

/** the frame's measures; `kind` names the editor's colour token (`--kind-<kind>-accent`) */
async function measure(page: Page, dialog: Locator, kind: string): Promise<Frame & { hover: string }> {
  const read = () =>
    dialog.evaluate((node, kindName) => {
      const colour = (token: string) => {
        const probe = document.createElement('div')
        probe.style.background = `var(${token})`
        node.append(probe)
        const value = getComputedStyle(probe).backgroundColor
        probe.remove()
        return value
      }
      const box = node.getBoundingClientRect()
      const style = getComputedStyle(node)
      const rtl = style.direction === 'rtl'
      const edge = (rect: DOMRect) => (rtl ? rect.left - box.left : box.right - rect.right)
      const title = node.querySelector('.gladoffice-dialog-title')!
      const titleStyle = getComputedStyle(title)
      const close = node.querySelector('.gladoffice-dialog-close')
      const closeBox = close?.getBoundingClientRect()
      const buttons = [...node.querySelectorAll('.gladoffice-dialog-actions button')]
      const primary = node.querySelector('.gladoffice-dialog-actions .gladoffice-dialog-primary')
      const last = buttons.at(-1)!.getBoundingClientRect()
      return {
        radius: style.borderTopLeftRadius,
        border: `${style.borderTopWidth} ${style.borderTopStyle}`,
        padding: style.paddingTop,
        titleSize: titleStyle.fontSize,
        titleWeight: titleStyle.fontWeight,
        close: closeBox
          ? { width: closeBox.width, height: closeBox.height, gap: edge(closeBox) }
          : null,
        buttons: buttons.map((button) => ({
          text: button.textContent!.trim(),
          primary: button === primary,
          height: button.getBoundingClientRect().height,
          radius: getComputedStyle(button).borderTopLeftRadius,
        })),
        lastGap: edge(last),
        fill: primary ? getComputedStyle(primary).backgroundColor : '',
        kind: colour(`--kind-${kindName}-accent`),
        hoverKind: colour(`--kind-${kindName}-accent-hover`),
        inside:
          box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight,
      }
    }, kind)
  // the pointer rests in the corner, so no earlier click leaves it over a button
  await page.mouse.move(0, 0)
  // an editor may ease its colours in after a theme switch: read once the primary holds still
  const settle = async () => {
    const primary = dialog.locator('.gladoffice-dialog-actions .gladoffice-dialog-primary')
    let last = ''
    for (let tries = 0; tries < 30; tries++) {
      const now = await primary.evaluate((node) => getComputedStyle(node).backgroundColor)
      if (now === last) return
      last = now
      await page.waitForTimeout(60)
    }
  }
  await settle()
  const frame = await read()
  await dialog.locator('.gladoffice-dialog-actions .gladoffice-dialog-primary').hover()
  // an editor may ease the colour in: read it once it holds still
  const primary = dialog.locator('.gladoffice-dialog-actions .gladoffice-dialog-primary')
  let hover = ''
  for (let tries = 0; tries < 30; tries++) {
    const now = await primary.evaluate((node) => getComputedStyle(node).backgroundColor)
    if (now === hover) break
    hover = now
    await page.waitForTimeout(60)
  }
  await page.mouse.move(0, 0)
  return { ...frame, hover }
}

function expectFrame(frame: Frame & { hover: string }) {
  expect(frame.radius).toBe('10px')
  expect(frame.border).toBe('1px solid')
  expect(frame.padding).toBe('20px')
  expect(frame.titleSize).toBe('15px')
  expect(frame.titleWeight).toBe('600')
  // a 28 px close button at the inline end, inside the padding
  expect(frame.close).not.toBeNull()
  expect(frame.close!.width).toBe(28)
  expect(frame.close!.height).toBe(28)
  expect(frame.close!.gap).toBeLessThanOrEqual(21)
  // the actions at the end, the primary last, 32 px tall with the 6 px radius
  expect(frame.buttons.at(-1)!.primary).toBe(true)
  expect(frame.buttons.filter((button) => button.primary)).toHaveLength(1)
  expect(frame.lastGap).toBeLessThanOrEqual(22)
  for (const button of frame.buttons) {
    expect(button.height, button.text).toBeGreaterThanOrEqual(32)
    expect(button.radius, button.text).toBe('6px')
  }
  // the primary is the kind colour, and darker with the pointer over it
  expect(frame.fill).toBe(frame.kind)
  expect(frame.hover).toBe(frame.hoverKind)
  expect(frame.inside).toBe(true)
}

/**
 * The frame in light and dark, at desktop width and then at a phone's; `area` names the
 * element the dialog must stay inside there (a card floats in its editor's canvas area).
 */
async function checkFrame(page: Page, dialog: Locator, kind: string, area?: string) {
  await expect(dialog).toBeVisible()
  expectFrame(await measure(page, dialog, kind))
  await page.emulateMedia({ colorScheme: 'dark' })
  expectFrame(await measure(page, dialog, kind))
  await page.emulateMedia({ colorScheme: 'light' })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(dialog).toBeVisible()
  expect((await measure(page, dialog, kind)).inside).toBe(true)
  if (area)
    expect(
      await dialog.evaluate((node, selector) => {
        const box = node.getBoundingClientRect()
        const within = node.closest(selector)!.getBoundingClientRect()
        return box.left >= within.left - 0.5 && box.right <= within.right + 0.5
      }, area),
    ).toBe(true)
  await page.setViewportSize({ width: 1280, height: 720 })
}

test('Image: Image size takes the dialog frame', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  await root.locator('[data-pe-image-menu]').click()
  await root.locator('[data-pe-command-imageSize]').click()
  const dialog = root.locator('[data-pe-dialog]')
  await checkFrame(page, dialog, 'image', '.pe-viewport')
  // the card floats at the canvas's top right: its position is the editor's own
  expect(await dialog.evaluate((node) => getComputedStyle(node).position)).toBe('absolute')
  // the close button is the dialog's Cancel: nothing resizes
  await dialog.locator('.gladoffice-dialog-close').click()
  await expect(dialog).toHaveCount(0)
  await expect(root.getByText('1200 × 800 px')).toBeVisible()
})

test('Audio: an effect dialog takes the dialog frame', async ({ page }, testInfo) => {
  const path = testInfo.outputPath('tone.wav')
  const tone = Float32Array.from({ length: 44100 }, (_, i) => 0.4 * Math.sin((i * 2 * Math.PI * 440) / 44100))
  await writeFile(path, writeWav([tone], 44100))
  await page.goto('/')
  await openFile(page, path)
  const root = await editor(page, 'audio')
  await root.getByRole('button', { name: 'Effects', exact: true }).click()
  await root.getByRole('menuitem', { name: 'Normalize', exact: true }).click()
  const dialog = root.locator('.au-dialog')
  await checkFrame(page, dialog, 'audio')
  // the close button is Cancel by another name: the sound stays as it was
  await dialog.locator('.gladoffice-dialog-close').click()
  await expect(dialog).toHaveCount(0)
  await expect(root.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
})

test('SVG: Export takes the dialog frame', async ({ page }) => {
  test.skip(!featureSvg, featureSvgOff)
  await page.goto('/#/new/svg')
  const root = await editor(page, 'svg')
  await root.getByRole('button', { name: 'Export…', exact: true }).first().click()
  const dialog = root.getByRole('dialog', { name: 'Export' })
  // Download waits while the export is made; its hover colour shows once it is enabled
  await expect(dialog.getByRole('button', { name: 'Download', exact: true })).toBeEnabled()
  await checkFrame(page, dialog, 'svg')
  await dialog.getByRole('button', { name: 'Close export dialog' }).click()
  await expect(dialog).toHaveCount(0)
})

test('Music: Transpose takes the dialog frame', async ({ page }) => {
  await page.goto('/')
  await openFile(page, resolve(repoRoot, 'fixtures/music/morning-light.gladmusic'))
  const root = await editor(page, 'music')
  await expect(root.locator('.music-render-state')).toHaveText('Ready', { timeout: 120_000 })
  await root.getByRole('button', { name: 'Transpose', exact: true }).click()
  const dialog = root.getByRole('dialog', { name: 'Transpose' })
  await checkFrame(page, dialog, 'music')
  await dialog.locator('.gladoffice-dialog-close').click()
  await expect(dialog).toHaveCount(0)
})
