// SPDX-License-Identifier: MIT
/**
 * Sample renders for the report tools (label-sizes.mjs, text-breaks.mjs): a seeded random
 * pick, a screenshot of the rendered page (or a band of a tall one) and sheets (WebP, or PNG
 * for a viewer that shows no WebP) composed in a second browser page: shots side by side with
 * titles, and a contact sheet of those.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { TEMPLATES_ROOT } from './browser.mjs'

const DIR = join(TEMPLATES_ROOT, 'templates')

/** every template id, sorted */
export const templateIds = () =>
  readdirSync(DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -5))
    .sort()

/** a template as stored (no pictures inlined) */
export const readTemplate = (id) => JSON.parse(readFileSync(join(DIR, `${id}.json`), 'utf8'))

/** a seeded random pick (mulberry32), so a run can be repeated: `{ rnd, pick(list, n) }` */
export function seeded(seed) {
  let a = Number(seed) >>> 0
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const pick = (list, n) => {
    const a = [...list]
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1))
      ;[a[i], a[j]] = [a[j], a[i]]
    }
    return a.slice(0, n)
  }
  return { rnd, pick }
}

/**
 * The band of a tall page worth showing for things at `top`..`bottom` (page px): the whole
 * page when it is at most 1.5 times as tall as wide, else a window of 0.7 to 1.6 widths
 * around them, with 120 px of margin. `undefined` is the whole page.
 */
export function bandOf(width, height, top, bottom) {
  if (height <= 1.5 * width) return undefined
  const from = top - 120
  const to = bottom + 120
  const win = Math.round(Math.min(1.6 * width, Math.max(0.7 * width, to - from)))
  const y = Math.max(0, Math.min(height - win, Math.round((from + to) / 2 - win / 2)))
  return { x: 0, y, width, height: win }
}

/** a PNG (base64) of the rendered `#artboard-page`, or of a `clip` of it (page px) */
export async function shootPage(page, width, height, clip) {
  const box = await page.locator('#artboard-page').boundingBox()
  const x = box?.x ?? 0
  const y = box?.y ?? 0
  const png = await page.screenshot({
    type: 'png',
    fullPage: true,
    clip: clip ? { ...clip, x: x + clip.x, y: y + clip.y } : { x, y, width, height },
  })
  return png.toString('base64')
}

/**
 * One or two PNG shots (base64) side by side on a white sheet, each titled, as WebP or PNG
 * (base64). `sheet` is a spare page of the same browser.
 * @param {import('playwright').Page} sheet
 * @param {string[]} shots
 * @param {string[]} titles
 * @param {'webp' | 'png'} [format]
 */
export async function composeSheet(sheet, shots, titles, format = 'webp') {
  return await sheet.evaluate(
    async ({ shots, titles, format }) => {
      const load = (b64) =>
        new Promise((res) => {
          const img = new Image()
          img.onload = () => res(img)
          img.src = `data:image/png;base64,${b64}`
        })
      const imgs = await Promise.all(shots.map(load))
      const k = Math.min(1, 1100 / imgs[0].width)
      const w = Math.round(imgs[0].width * k)
      const h = Math.max(...imgs.map((im) => Math.round(im.height * k)))
      const bar = 34
      const c = document.createElement('canvas')
      c.width = imgs.length * w + (imgs.length - 1) * 12
      c.height = h + bar
      const x = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'))
      x.fillStyle = '#ffffff'
      x.fillRect(0, 0, c.width, c.height)
      x.fillStyle = '#111111'
      x.font = '600 20px sans-serif'
      imgs.forEach((im, i) => {
        const left = i * (w + 12)
        x.fillText(titles[i] ?? '', left + 6, 24)
        x.drawImage(im, left, bar, w, Math.round(im.height * k))
        x.strokeStyle = '#999999'
        x.strokeRect(left + 0.5, bar + 0.5, w - 1, Math.round(im.height * k) - 1)
      })
      return c.toDataURL(`image/${format}`, 0.88).split(',')[1]
    },
    { shots, titles, format },
  )
}

/** Sheets (base64, WebP or PNG as `format`) in a grid of `cols` columns, each `cell` px wide, as one image */
export async function contactSheet(sheet, webps, cols, cell, format = 'webp') {
  return await sheet.evaluate(
    async ({ webps, cols, cell, format }) => {
      const load = (b64) =>
        new Promise((res) => {
          const img = new Image()
          img.onload = () => res(img)
          img.src = `data:image/${format};base64,${b64}`
        })
      const all = await Promise.all(webps.map(load))
      const high = (im) => Math.round((im.height * cell) / im.width)
      const rowsH = []
      all.forEach((im, i) => {
        const r = Math.floor(i / cols)
        rowsH[r] = Math.max(rowsH[r] ?? 0, high(im))
      })
      const c = document.createElement('canvas')
      c.width = cols * cell + (cols + 1) * 10
      c.height = rowsH.reduce((s, h) => s + h + 10, 10)
      const x = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'))
      x.fillStyle = '#d8d8d8'
      x.fillRect(0, 0, c.width, c.height)
      let y = 10
      for (let r = 0; r < rowsH.length; r++) {
        for (let k = 0; k < cols; k++) {
          const im = all[r * cols + k]
          if (im) x.drawImage(im, 10 + k * (cell + 10), y, cell, high(im))
        }
        y += rowsH[r] + 10
      }
      return c.toDataURL(`image/${format}`, 0.85).split(',')[1]
    },
    { webps, cols, cell, format },
  )
}

/**
 * Outline elements of the rendered page (page px, `[[id, colour], …]`) with boxes drawn over
 * it; returns the top and bottom of what was outlined, `null` when none was found.
 */
export async function outline(page, items) {
  return await page.evaluate((items) => {
    const root = /** @type {HTMLElement} */ (document.getElementById('artboard-page'))
    const at = root.getBoundingClientRect()
    let top = Infinity
    let bottom = -Infinity
    for (const [id, color] of items) {
      const node = root.querySelector(`[data-el-id="${id}"]`)
      if (!node) continue
      const r = node.getBoundingClientRect()
      top = Math.min(top, r.top - at.top)
      bottom = Math.max(bottom, r.bottom - at.top)
      const d = document.createElement('div')
      d.style.cssText = `position:absolute;left:${r.left - at.left - 3}px;top:${r.top - at.top - 3}px;width:${r.width + 6}px;height:${r.height + 6}px;border:3px solid ${color};box-sizing:border-box;pointer-events:none;z-index:2147483000`
      root.append(d)
    }
    return Number.isFinite(top) ? { top, bottom } : null
  }, items)
}
