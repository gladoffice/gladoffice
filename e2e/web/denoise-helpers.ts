// SPDX-License-Identifier: Apache-2.0
// Smart Denoise's picture and checks, shared by the web and the desktop specs.
import { expect, type Locator } from '@playwright/test'

/** a 24-bit TGA (top row first) of a grey ramp with strong, fixed-seed noise */
export function noisyTga(width = 256, height = 192): Buffer {
  const file = Buffer.alloc(18 + width * height * 3)
  file[2] = 2
  file.writeUInt16LE(width, 12)
  file.writeUInt16LE(height, 14)
  file[16] = 24
  file[17] = 0x20
  let seed = 7
  const noise = () => ((seed = (seed * 1103515245 + 12345) >>> 0) % 81) - 40
  for (let p = 0; p < width * height; p++) {
    const base = 60 + Math.round((140 * (p % width)) / width)
    for (let c = 0; c < 3; c++) file[18 + p * 3 + c] = Math.max(0, Math.min(255, base + noise()))
  }
  return file
}

/** the mean difference of neighbouring pixels in the middle of the canvas: the noise */
export function roughness(canvas: Locator): Promise<number> {
  return canvas.evaluate((node) => {
    const c = node as HTMLCanvasElement
    const size = 40
    const x0 = Math.floor(c.width / 2 - size / 2)
    const y0 = Math.floor(c.height / 2 - size / 2)
    const d = c.getContext('2d')!.getImageData(x0, y0, size, size).data
    let sum = 0
    for (let y = 0; y < size; y++)
      for (let x = 1; x < size; x++)
        sum += Math.abs(d[(y * size + x) * 4]! - d[(y * size + x - 1) * 4]!)
    return sum / (size * (size - 1))
  })
}

/** Filter › Smart Denoise… on the image editor `root`: its dialog, or null in a build without the model */
export async function openSmartDenoise(root: Locator): Promise<Locator | null> {
  await expect(root.locator('.pe-status')).toContainText('256 × 192')
  await root.locator('[data-pe-filter-menu]').click()
  // the menu draws after the click: count its rows only once its first row is there
  await expect(root.locator('[data-pe-command-looks]')).toBeVisible()
  const row = root.locator('[data-pe-command-smartDenoise]')
  if ((await row.count()) === 0) return null
  await row.click()
  return root.getByRole('dialog', { name: 'Smart Denoise', exact: true })
}
