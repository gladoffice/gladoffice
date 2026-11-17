#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Website template QA scan (docs/spec/quality.md, Website template QA scan). Exports each
 * website or app template with the editor's web exporter (the render harness's `__exportHtml`,
 * both colour schemes as the editor's export carries them), opens every page in headless
 * Chromium and reports:
 *
 * - A, 320 px against 1280 and 390 px: sideways scrolling, texts, pictures and links shown at
 *   1280 px and lost at 320 px (deliberate phone hiding listed apart), clipped text, overlaps
 *   new at 320 px, text under 12 px, tap targets under 44 px;
 * - B, hover and keyboard focus of every link and button (1280 and 390 px; focus at 1280):
 *   something drawn over the text, the text's ink gone, low contrast in the state, stacked
 *   effects that run into other texts;
 * - C, light and dark (`prefers-color-scheme`) at 1280 and 390 px: every text's contrast with
 *   the pixels actually drawn behind its letters (texture and picture aware);
 * - D, structure (1280 px): SVGs CSS would draw, links smaller than their buttons, hovers off
 *   their link, nested interactive elements, links whose hover changes nothing;
 * - E, idle motion (1280 px, full motion): what still moves once the page has settled, and a
 *   declared scroll parallax that does not move over a 400 px scroll;
 * - F, right to left (1280 and 390 px): a text flush to a side of the window (`rtl-edge`);
 * - G, the collapsed nav's menu opened (390 and 320 px, light and dark): a panel or link past
 *   the window (`menu-off-screen`), links under 4.5:1 on the panel (`menu-low-contrast`);
 * - H, spacing (1440 px): empty space in a section far larger than its type (`gap-too-large`).
 *
 * Writes `<out>/report.json`, `<out>/contact.html` (cropped screenshots per finding) and the
 * exported pages under `<out>/<id>/site/`.
 *
 *   node tools/website-qa.mjs <id…> [--ids file] [--out dir] [--workers 3] [--no-hover]
 *     [--no-structure] [--no-idle] [--only static,hover,structure,idle,menu,gap]
 *
 * Set GLADOFFICE_RENDER_URL to a running render harness (packages/artboard dev/render.html);
 * without it one is started on a free port. Run it niced on a shared machine.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { PNG } from 'pngjs'
import { TEMPLATES_ROOT, inlineAssetsForRender, withRenderPage } from './lib/browser.mjs'
import {
  contactSheet,
  contrastFinding,
  counts,
  deliberatePhone,
  effectsOf,
  gapFindings,
  menuFindings,
  inkOf,
  narrowFindings,
  rtlEdgeFindings,
  sharedArea,
  shown,
  stateFindings,
  unionBox,
} from './website-qa-core.mjs'
import {
  hidePinned,
  hideText,
  hoverTargets,
  layoutOf,
  linkState,
  motionSample,
  restPoint,
  settle,
  stateCheck,
  structureOf,
  styleOf,
  targetBox,
} from './website-qa-page.mjs'
import { menuPanel, menuToggles, sectionBlocks } from './website-qa-page-nav.mjs'

/** the static passes: width, scheme */
const STATIC = [
  [1280, 'light'],
  [1280, 'dark'],
  [390, 'light'],
  [390, 'dark'],
  [320, 'light'],
]
/** the hover and focus passes: width, scheme (focus at 1280 px light only) */
const HOVER = [
  [1280, 'light'],
  [1280, 'dark'],
  [390, 'light'],
]
const HEIGHT = (w) => (w < 600 ? 800 : 900)
/** Chromium's tallest screenshot */
const MAX_SHOT = 16000
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const decode = (buf) => PNG.sync.read(buf)
/** two same-size shots differ in more than 0.5 % of their pixels */
function differs(a, b) {
  let n = 0
  for (let i = 0; i < a.data.length; i += 4)
    if (
      Math.abs(a.data[i] - b.data[i]) +
        Math.abs(a.data[i + 1] - b.data[i + 1]) +
        Math.abs(a.data[i + 2] - b.data[i + 2]) >
      30
    )
      n++
  return n > 0.005 * (a.data.length / 4)
}

function crop(img, box, pad = 16, maxH = 900) {
  if (!box) return null
  const x = Math.max(0, Math.floor(box.x - pad))
  const y = Math.max(0, Math.floor(box.y - pad))
  const w = Math.min(img.width - x, Math.ceil(box.w + 2 * pad))
  const h = Math.min(img.height - y, Math.ceil(box.h + 2 * pad), maxH)
  if (w < 1 || h < 1) return null
  const out = new PNG({ width: w, height: h })
  PNG.bitblt(img, out, x, y, w, h, 0, 0)
  return PNG.sync.write(out)
}

/** a screenshot of the whole page (up to Chromium's limit), decoded */
async function shot(page, height) {
  const full = height <= MAX_SHOT
  const buf = await page.screenshot({
    type: 'png',
    fullPage: full,
    ...(full ? {} : { clip: { x: 0, y: 0, width: page.viewportSize().width, height: MAX_SHOT } }),
    timeout: 120_000,
  })
  return decode(buf)
}

/**
 * The findings of one exported page (a file or URL). `deliberate`: `deliberatePhone` of its
 * template; `seen`: hover signatures already checked in this template (per width); `shots`:
 * where crops go (none written without it).
 */
export async function scanPage(
  browser,
  url,
  {
    deliberate = new Map(),
    seen = new Map(),
    shots = /** @type {string | null} */ (null),
    hover = true,
    label = 'page',
    stats = /** @type {Record<string, number>} */ ({}),
    structure = true,
    idle = true,
    menu = true,
    gap = true,
    /** the static passes (320 px, light and dark, right to left) */
    still = true,
  } = {},
) {
  const findings = []
  let n = 0
  const save = (img, box, tag) => {
    if (!shots || !img || !box) return null
    const png = crop(img, box)
    if (!png) return null
    const file = join(shots, `${label}-${++n}-${tag}.png`)
    writeFileSync(file, png)
    return file
  }
  const add = (f, width, scheme, pics) => {
    const out = { page: label, width, ...(scheme ? { scheme } : {}), ...f }
    out.shots = pics.filter((p) => p.src)
    findings.push(out)
  }
  const tick = (k, t) =>
    (stats[k] = Math.round(((stats[k] ?? 0) + (Date.now() - t) / 1000) * 10) / 10)
  const t0 = Date.now()
  const layouts = {}
  const images = {}
  for (const [w, scheme] of still ? STATIC : []) {
    const ctx = await browser.newContext({
      viewport: { width: w, height: HEIGHT(w) },
      colorScheme: scheme,
      reducedMotion: 'reduce',
      deviceScaleFactor: 1,
    })
    const page = await ctx.newPage()
    page.on('pageerror', () => {})
    await page.goto(url, { waitUntil: 'load', timeout: 120_000 })
    await page.evaluate(settle)
    const lay = await page.evaluate(layoutOf)
    const vis = await shot(page, lay.height)
    if (scheme === 'light') layouts[w] = lay
    images[`${w}-${scheme}`] = vis
    if (w !== 320) {
      await page.evaluate(hideText, [true])
      await wait(30)
      const hid = await shot(page, lay.height)
      // a text under a fixed or sticky box in the full-page shot (a tab bar over the first
      // screen's button) is seen once the page scrolls: measured with those boxes hidden
      const under = (e) => !e.pinned && sharedArea(e.ink, lay.pins) > 0
      let unpinned = null
      if (lay.els.some((e) => e.type === 'text' && e.ink?.length && under(e))) {
        await page.evaluate(hidePinned, true)
        const h = await shot(page, lay.height)
        await page.evaluate(hideText, [false])
        await wait(30)
        unpinned = [await shot(page, lay.height), h]
        await page.evaluate(hidePinned, false)
      }
      for (const e of lay.els) {
        if (e.type !== 'text' || !shown(e, lay.vw) || !e.ink?.length || (e.drawn ?? 1) < 0.9)
          continue
        const [v, h] = unpinned && under(e) ? unpinned : [vis, hid]
        const f = contrastFinding(e, inkOf(v, h, e.ink))
        if (f)
          add(
            {
              ...f,
              id: e.id,
              text: e.text,
              fontSize: Math.round(e.fontSize * 10) / 10,
              box: unionBox(e.ink),
            },
            w,
            scheme,
            [],
          )
      }
      stats.texts = (stats.texts ?? 0) + lay.els.filter((e) => e.type === 'text').length
    }
    await ctx.close()
  }
  // the static findings' crops
  // the same contrast finding in light and dark (a page the scheme does not change) is one
  const light = new Map(
    findings.filter((f) => f.scheme === 'light').map((f) => [`${f.kind}|${f.id}|${f.width}`, f]),
  )
  for (let i = findings.length - 1; i >= 0; i--) {
    const f = findings[i]
    const l = f.scheme === 'dark' && light.get(`${f.kind}|${f.id}|${f.width}`)
    if (l && Math.abs(l.ratio - f.ratio) < 0.05) {
      l.scheme = 'light, dark'
      findings.splice(i, 1)
    }
  }
  for (const f of findings)
    f.shots = [
      {
        src: save(images[`${f.width}-${f.scheme.split(',')[0]}`], f.box, f.kind),
        label: `${f.width} px ${f.scheme}`,
      },
    ].filter((s) => s.src)
  // a page the dark scheme leaves as it is: its scheme switch does nothing
  const [a, b] = [images['1280-light'], images['1280-dark']]
  if (a && b && a.width === b.width) {
    let same = 0
    const n = Math.min(a.data.length, b.data.length)
    for (let i = 0; i < n; i += 4)
      if (
        Math.abs(a.data[i] - b.data[i]) +
          Math.abs(a.data[i + 1] - b.data[i + 1]) +
          Math.abs(a.data[i + 2] - b.data[i + 2]) <
        24
      )
        same++
    const share = same / (n / 4)
    if (share > 0.97)
      add(
        { kind: 'dark-unchanged', id: null, same: Math.round(share * 1000) / 1000 },
        1280,
        'dark',
        [],
      )
  }
  tick('staticSeconds', t0)
  const t1 = Date.now()
  for (const f of still
    ? narrowFindings(layouts[1280], layouts[390], layouts[320], deliberate)
    : []) {
    const pics = [{ src: save(images['320-light'], f.box, f.kind), label: '320 px' }]
    const box1280 = /** @type {{ box1280?: unknown }} */ (f).box1280
    if (box1280)
      pics.push({ src: save(images['1280-light'], box1280, `${f.kind}-1280`), label: '1280 px' })
    add(f, 320, null, pics)
  }
  for (const w of still ? [1280, 390] : [])
    for (const f of rtlEdgeFindings(layouts[w]))
      add(f, w, null, [{ src: save(images[`${w}-light`], f.box, f.kind), label: `${w} px` }])
  if (hover)
    for (const [w, scheme] of HOVER) {
      const ctx = await browser.newContext({
        viewport: { width: w, height: HEIGHT(w) },
        colorScheme: scheme,
        deviceScaleFactor: 1,
      })
      const page = await ctx.newPage()
      page.on('pageerror', () => {})
      await page.goto(url, { waitUntil: 'load', timeout: 120_000 })
      await page.evaluate(settle)
      const done = seen.get(`${w}-${scheme}`) ?? new Set()
      seen.set(`${w}-${scheme}`, done)
      const targets = (await page.evaluate(hoverTargets)).filter((t) => !done.has(t.sig))
      // keyboard focus shows its ring once a key was pressed
      await page.keyboard.press('Tab')
      await page.evaluate(() => /** @type {HTMLElement | null} */ (document.activeElement)?.blur())
      // a target whose hover changes nothing (at 1280 px light, first) is not hovered again
      const changed = seen.get('changed') ?? new Map()
      seen.set('changed', changed)
      for (const t of targets) {
        done.add(t.sig)
        if (changed.get(t.same) === false) continue
        const box = await page.evaluate(targetBox, t.i)
        if (!box.clip || !box.lines.length) continue
        stats[`hovered${w}${scheme}`] = (stats[`hovered${w}${scheme}`] ?? 0) + 1
        const rest = await page.evaluate(restPoint)
        await page.mouse.move(rest[0], rest[1])
        await wait(260)
        const clip = box.clip
        const s0 = await page.evaluate(styleOf, t.i)
        const v0 = decode(await page.screenshot({ clip, type: 'png' }))
        await page.evaluate(hideText, [true, t.i])
        const h0 = decode(await page.screenshot({ clip, type: 'png' }))
        await page.evaluate(hideText, [false, t.i])
        const m0 = inkOf(v0, h0, box.lines)
        /** @type {[string, () => Promise<unknown>][]} */
        const states = [['hover', () => page.mouse.move(box.point[0], box.point[1])]]
        if (w === 1280 && scheme === 'light')
          states.push([
            'focus',
            () =>
              page.evaluate(
                (i) =>
                  /** @type {HTMLElement} */ (document.querySelector(`[data-qa-t="${i}"]`)).focus({
                    preventScroll: true,
                  }),
                t.i,
              ),
          ])
        for (const [state, enter] of states) {
          await enter()
          await wait(360)
          const s1 = await page.evaluate(styleOf, t.i)
          const chk = await page.evaluate(stateCheck, [t.i, s0.rect])
          const v1 = decode(await page.screenshot({ clip, type: 'png' }))
          await page.evaluate(hideText, [true, t.i])
          const h1 = decode(await page.screenshot({ clip, type: 'png' }))
          await page.evaluate(hideText, [false, t.i])
          const m1 = inkOf(v1, h1, box.lines)
          const effects = effectsOf(s0.snaps, s1.snaps)
          if (state === 'hover' && !changed.has(t.same))
            changed.set(t.same, effects.length > 0 || differs(v0, v1))
          const fs = stateFindings(
            state,
            {
              ...t,
              colour: { hex: s0.colour, plain: true },
              colourAfter: { hex: s1.colour, plain: true },
            },
            m0,
            m1,
            chk.cover,
            effects,
            chk.bumps,
          )
          for (const f of fs) {
            const b = { x: 0, y: 0, w: clip.width, h: clip.height }
            add(f, w, scheme, [
              { src: save(v0, b, `${f.kind}-rest`), label: 'at rest' },
              { src: save(v1, b, `${f.kind}-${state}`), label: state },
            ])
          }
          // the next target rests the pointer first; focus needs the hover gone now
          if (state === 'hover' && states.length > 1) {
            await page.mouse.move(rest[0], rest[1])
            await wait(260)
          } else if (state === 'focus')
            await page.evaluate(() =>
              /** @type {HTMLElement | null} */ (document.activeElement)?.blur(),
            )
        }
      }
      await ctx.close()
    }
  tick('hoverSeconds', t1)
  if (structure) {
    const t2 = Date.now()
    for (const f of await structureFindings(browser, url)) add(f, 1280, 'light', [])
    tick('structureSeconds', t2)
  }
  if (idle) {
    const t3 = Date.now()
    for (const f of await idleFindings(browser, url)) add(f, 1280, 'light', [])
    for (const f of await parallaxFindings(browser, url)) add(f, 1280, 'light', [])
    tick('idleSeconds', t3)
  }
  if (menu) {
    const t4 = Date.now()
    for (const f of await menuChecks(
      browser,
      url,
      /** @type {((png: Buffer, tag: string) => string) | null} */ (
        shots &&
          ((png, tag) => {
            const file = join(shots, `${label}-${++n}-${tag}.png`)
            writeFileSync(file, png)
            return file
          })
      ),
    )) {
      const { width, scheme, shot: src, ...rest } = f
      add(rest, width, scheme, src ? [{ src, label: `${width} px ${scheme}, menu open` }] : [])
    }
    tick('menuSeconds', t4)
  }
  if (gap) {
    const t5 = Date.now()
    for (const f of await gapChecks(browser, url)) add(f, 1440, 'light', [])
    tick('gapSeconds', t5)
  }
  // a focus finding that repeats the hover one is folded into it
  const hovered = new Map(
    findings
      .filter((f) => f.state === 'hover')
      .map((f) => [`${f.kind}|${f.id}|${f.width}|${f.scheme}`, f]),
  )
  const out = findings.filter((f) => {
    const h = f.state === 'focus' && hovered.get(`${f.kind}|${f.id}|${f.width}|${f.scheme}`)
    if (!h) return true
    h.state = 'hover, focus'
    h.shots.push(...f.shots.slice(1))
    return false
  })
  // a text with the same finding at 1280 and 390 px is listed once
  const key = (f) => `${f.kind}|${f.id}|${f.scheme}|${f.state ?? ''}`
  const at1280 = new Set(out.filter((f) => f.width === 1280).map(key))
  return out.filter((f) => f.width !== 390 || !at1280.has(key(f)) || f.kind.startsWith('lost'))
}

/**
 * The structure findings of a page (docs/spec/quality.md, Website template QA scan, Structure)
 * at 1280 px, light: `structureOf`'s, and `link-without-hover` for each link whose state with
 * the pointer on it is the same as at rest.
 */
export async function structureFindings(browser, url) {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 1,
  })
  const page = await ctx.newPage()
  page.on('pageerror', () => {})
  await page.goto(url, { waitUntil: 'load', timeout: 120_000 })
  await page.evaluate(settle)
  const { findings, links } = await page.evaluate(structureOf)
  for (let i = 0; i < links; i++) {
    const rest = await page.evaluate(restPoint)
    await page.mouse.move(rest[0], rest[1])
    const before = await page.evaluate(linkState, [i, true])
    if (!before) continue
    await wait(260)
    const s0 = await page.evaluate(linkState, [i, false])
    await page.mouse.move(before.point[0], before.point[1])
    await wait(360)
    const s1 = await page.evaluate(linkState, [i, false])
    if (s0.snap.join('\n') === s1.snap.join('\n'))
      findings.push({ kind: 'link-without-hover', id: s0.id })
  }
  await ctx.close()
  return findings
}

/**
 * What still moves once a page is still (docs/spec/quality.md, Website template QA scan, Idle
 * motion): full motion at 1280 px, scrolled through and back, entrances given up to 8 s, then
 * six samples over 3 s; `idle-motion` per element that changed with no bounded animation of
 * its own still running, or that runs without end; `picture-box-moves` per picture whose own
 * box changed.
 */
export async function idleFindings(browser, url, { settleMs = 8000, sampleMs = 3000 } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 1,
  })
  const page = await ctx.newPage()
  page.on('pageerror', () => {})
  await page.goto(url, { waitUntil: 'load', timeout: 120_000 })
  await page.mouse.move(1, 899)
  const height = await page.evaluate(() => document.documentElement.scrollHeight)
  for (let y = 0; y < height; y += 600) {
    await page.evaluate((v) => scrollTo(0, v), y)
    await wait(120)
  }
  await page.evaluate(() => scrollTo(0, 0))
  const t0 = Date.now()
  while (Date.now() - t0 < settleMs) {
    const busy = await page.evaluate(() =>
      document.getAnimations().some((a) => {
        const t = a.effect?.getComputedTiming()
        return a.playState === 'running' && Number.isFinite(t?.endTime)
      }),
    )
    if (!busy) break
    await wait(200)
  }
  await wait(300)
  const samples = []
  for (let k = 0; k < 6; k++) {
    samples.push(await page.evaluate(motionSample))
    if (k < 5) await wait(sampleMs / 5)
  }
  await ctx.close()
  const out = []
  const first = samples[0].els
  const busy = new Set(samples.flatMap((s) => s.busy))
  for (const id of Object.keys(first)) {
    const base = id.split(':')[0]
    const changed = samples.some((s) => s.els[id] !== undefined && s.els[id] !== first[id])
    // a bounded pass still playing (a 14 s Ken Burns) will rest: not idle motion
    if (changed && !busy.has(base)) out.push({ kind: 'idle-motion', id, why: 'changes' })
  }
  // a picture's zoom moves the picture inside its frame, never its own box (motion.md, 2.4)
  for (const id of Object.keys(samples[0].boxes))
    if (samples.some((s) => s.boxes[id] !== undefined && s.boxes[id] !== samples[0].boxes[id]))
      out.push({ kind: 'picture-box-moves', id })
  for (const id of new Set(samples.flatMap((s) => s.endless)))
    if (!out.some((f) => f.id === id)) out.push({ kind: 'idle-motion', id, why: 'endless' })
  return out
}

/**
 * Parallax that stays put (docs/spec/quality.md, Website template QA scan, Idle motion; 2026-11-03):
 * full motion at 1280 px, each element the page's timeline gives a `scroll-parallax` is
 * brought to 60 % of the viewport, left to finish its entrance, then scrolled 400 px;
 * `parallax-static` when its picture (the part that pans in its frame, else the element)
 * moved under 5 px per 100 px of scroll against the page.
 */
export async function parallaxFindings(browser, url, { settleMs = 1200 } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 1,
  })
  const page = await ctx.newPage()
  page.on('pageerror', () => {})
  await page.goto(url, { waitUntil: 'load', timeout: 120_000 })
  const ids = await page.evaluate(() => [
    ...new Set(
      [...document.scripts].flatMap((s) =>
        [...s.text.matchAll(/"id":"([^"]+)","effect":"scroll-parallax"/g)].map((m) => m[1]),
      ),
    ),
  ])
  const where = (id) =>
    page.evaluate((id) => {
      const n = document.querySelector(`[data-el-id="${CSS.escape(id)}"]`)
      if (!n) return null
      const t = n.querySelector('[data-motion-part="picture"]') ?? n
      return {
        y: t.getBoundingClientRect().top + scrollY,
        top: n.getBoundingClientRect().top + scrollY,
        scroll: scrollY,
      }
    }, id)
  const frames = () =>
    page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  const out = []
  for (const id of ids) {
    const at = await where(id)
    if (!at) continue
    await page.evaluate((y) => scrollTo(0, Math.max(0, y)), at.top - 900 * 0.6)
    await frames()
    await wait(settleMs)
    const a = await where(id)
    await page.evaluate(() => scrollBy(0, 400))
    await frames()
    await wait(150)
    const b = await where(id)
    const scrolled = b.scroll - a.scroll
    if (scrolled < 200) continue
    const per100 = Math.round((Math.abs(b.y - a.y) / scrolled) * 1000) / 10
    if (per100 < 5) out.push({ kind: 'parallax-static', id, per100 })
  }
  await ctx.close()
  return out
}

/** the menu passes: width, scheme */
/** @type {[number, string][]} */
const MENU = [
  [390, 'light'],
  [390, 'dark'],
  [320, 'light'],
  [320, 'dark'],
]

/**
 * The collapsed nav's menus opened (docs/spec/quality.md, Website template QA scan, Menu):
 * at 390 and 320 px in light and dark, each drawn menu button clicked and the open panel
 * judged by `menuFindings`; a finding the two schemes share is listed once. `save(png, tag)`
 * keeps a shot of the window with the menu open.
 */
export async function menuChecks(
  browser,
  url,
  save = /** @type {((png: Buffer, tag: string) => string) | null} */ (null),
) {
  /** @type {{ kind: string, id: string | null, width: number, scheme: string, shot?: string, side?: string, [field: string]: unknown }[]} */
  const out = []
  for (const [w, scheme] of MENU) {
    const ctx = await browser.newContext({
      viewport: { width: w, height: HEIGHT(w) },
      colorScheme: scheme,
      reducedMotion: 'reduce',
      deviceScaleFactor: 1,
    })
    const page = await ctx.newPage()
    page.on('pageerror', () => {})
    await page.goto(url, { waitUntil: 'load', timeout: 120_000 })
    await page.evaluate(() => document.fonts?.ready)
    const toggles = await page.evaluate(menuToggles)
    const all = page.locator('details.al-menu>summary,details.r-menu>summary')
    for (const i of toggles) {
      try {
        await all.nth(i).click({ timeout: 5000 })
      } catch {
        const off = await page.evaluate((k) => {
          const r = document
            .querySelectorAll('details.al-menu>summary,details.r-menu>summary')
            .item(k)
            .getBoundingClientRect()
          return r.left < -1 || r.right > document.documentElement.clientWidth + 1
        }, i)
        out.push({
          kind: 'menu-off-screen',
          id: null,
          why: off ? 'button off screen' : 'button cannot be clicked',
          width: w,
          scheme,
        })
        continue
      }
      await wait(150)
      const fs = menuFindings(await page.evaluate(menuPanel, i))
      const shot =
        fs.length && save ? save(await page.screenshot({ type: 'png' }), fs[0].kind) : null
      for (const f of fs) out.push({ ...f, width: w, scheme, ...(shot ? { shot } : {}) })
      await page.evaluate((k) => {
        const d = document.querySelectorAll('details.al-menu>summary,details.r-menu>summary')[k]
          ?.parentElement
        if (d) /** @type {HTMLDetailsElement} */ (d).open = false
      }, i)
    }
    await ctx.close()
  }
  // the same finding in light and dark is one
  const seen = new Map()
  return out.filter((f) => {
    const k = `${f.kind}|${f.id}|${f.width}|${f.side ?? ''}`
    const had = seen.get(k)
    if (had && had.scheme !== f.scheme) {
      had.scheme = 'light, dark'
      return false
    }
    seen.set(k, f)
    return true
  })
}

/**
 * Empty space in each section at 1440 px (docs/spec/quality.md, Website template QA scan,
 * Spacing), judged by `gapFindings`.
 */
export async function gapChecks(browser, url) {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
    deviceScaleFactor: 1,
  })
  const page = await ctx.newPage()
  page.on('pageerror', () => {})
  await page.goto(url, { waitUntil: 'load', timeout: 120_000 })
  await page.evaluate(() => document.fonts?.ready)
  await wait(200)
  const sections = await page.evaluate(sectionBlocks)
  await ctx.close()
  return gapFindings(sections)
}

/** the same finding on several pages (the export's own controls, a shared header) listed once */
function onePerTemplate(findings) {
  const first = new Map()
  return findings.filter((f) => {
    const k = [f.kind, f.id, f.text, f.width, f.scheme, f.state].join('|')
    const had = first.get(k)
    if (!had) {
      first.set(k, f)
      return true
    }
    had.pages = [...(had.pages ?? [had.page]), f.page]
    return false
  })
}

/** one template: export, every page scanned */
async function scanTemplate(browser, harness, id, scheme, out, hover, more = {}) {
  const t0 = Date.now()
  const template = JSON.parse(readFileSync(join(TEMPLATES_ROOT, 'templates', `${id}.json`), 'utf8'))
  if (template.category !== 'website' && template.category !== 'mobile-app')
    return { id, error: `not a website or app (${template.category})`, findings: [] }
  const tin = inlineAssetsForRender(template)
  tin.kind = template.category === 'mobile-app' ? 'app' : 'site'
  const { pages, names } = await harness.evaluate(
    ([t, s]) => window.__exportHtml(t, s ? { scheme: s } : {}),
    [tin, scheme],
  )
  const site = join(out, id, 'site')
  const shots = join(out, id, 'shots')
  mkdirSync(site, { recursive: true })
  mkdirSync(shots, { recursive: true })
  pages.forEach((html, i) => writeFileSync(join(site, names[i]), html))
  const deliberate = deliberatePhone(template)
  const seen = new Map()
  const findings = []
  const timing = {}
  /** @type {Record<string, number>} */
  const stats = {}
  for (const name of names) {
    const p0 = Date.now()
    findings.push(
      ...(await scanPage(browser, pathToFileURL(join(site, name)).href, {
        deliberate,
        seen,
        shots,
        hover,
        stats,
        ...more,
        label: name.replace(/\.html$/, ''),
      })),
    )
    timing[name] = Math.round((Date.now() - p0) / 100) / 10
  }
  const kept = onePerTemplate(findings)
  for (const f of kept) for (const s of f.shots) s.src = relative(out, s.src)
  return {
    id,
    pages: names,
    seconds: Math.round((Date.now() - t0) / 100) / 10,
    timing,
    stats,
    findings: kept,
  }
}

async function main() {
  const args = process.argv.slice(2)
  const opt = (k, d) => {
    const i = args.indexOf(k)
    return i >= 0 ? args.splice(i, 2)[1] : d
  }
  const idsFile = opt('--ids')
  const out = resolve(opt('--out', join(TEMPLATES_ROOT, '.render', 'website-qa')))
  const workers = Math.max(1, Number(opt('--workers', 1)))
  const hoverOff = args.includes('--no-hover')
  const only = opt('--only')
  const on = (k) => !only || only.split(',').includes(k)
  const structure = !args.includes('--no-structure') && on('structure')
  const idle = !args.includes('--no-idle') && on('idle')
  const more = { structure, idle, menu: on('menu'), gap: on('gap'), still: on('static') }
  const ids = args
    .filter((a) => !a.startsWith('--'))
    .map((a) => /** @type {string} */ (a.split('/').pop()).replace(/\.json$/, ''))
  if (idsFile) ids.push(...readFileSync(idsFile, 'utf8').split(/\s+/).filter(Boolean))
  if (!ids.length) {
    console.error(
      'usage: website-qa.mjs <id…> [--ids file] [--out dir] [--workers 3] [--no-hover] [--no-structure] [--no-idle] [--only static,hover,structure,idle,menu,gap]',
    )
    process.exit(2)
  }
  mkdirSync(out, { recursive: true })
  const schemes = {}
  for (let i = 0; i < ids.length; i += 200)
    Object.assign(
      schemes,
      JSON.parse(
        execFileSync(
          'bun',
          [join(TEMPLATES_ROOT, 'tools', 'lib', 'website-schemes.ts'), ...ids.slice(i, i + 200)],
          { encoding: 'utf8', maxBuffer: 1 << 26 },
        ),
      ),
    )
  const results = []
  const queue = [...ids]
  const t0 = Date.now()
  await withRenderPage(async (first) => {
    const browser = first.context().browser()
    const url = first.url()
    const worker = async (k) => {
      let harness = first
      if (k) {
        harness = await browser.newPage()
        await harness.goto(url)
        await harness.waitForFunction(() => typeof window.__exportHtml === 'function', null, {
          timeout: 60_000,
        })
      }
      while (queue.length) {
        const id = queue.shift()
        let r
        try {
          r = await scanTemplate(
            browser,
            harness,
            id,
            schemes[id],
            out,
            !hoverOff && on('hover'),
            more,
          )
        } catch (e) {
          r = {
            id,
            error: String(/** @type {Error | undefined} */ (e)?.message ?? e).slice(0, 500),
            findings: [],
          }
        }
        results.push(r)
        const c = r.findings.filter(counts).length
        console.log(
          `${r.error ? '✗' : c ? '•' : '✓'} ${id}${r.error ? `: ${r.error}` : `: ${c} finding(s), ${r.seconds} s`}`,
        )
        writeFileSync(
          join(out, 'report.json'),
          JSON.stringify(
            { seconds: Math.round((Date.now() - t0) / 1000), templates: results },
            null,
            1,
          ),
        )
      }
    }
    await Promise.all(Array.from({ length: workers }, (_, k) => worker(k)))
  })
  results.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
  const report = { seconds: Math.round((Date.now() - t0) / 1000), templates: results }
  writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 1))
  writeFileSync(join(out, 'contact.html'), contactSheet(report))
  const tally = {}
  for (const r of results) for (const f of r.findings) tally[f.kind] = (tally[f.kind] ?? 0) + 1
  console.log(
    Object.entries(tally)
      .map(([k, v]) => `${k} ${v}`)
      .join(', ') || 'no findings',
  )
  console.log(`report: ${join(out, 'report.json')}\ncontact sheet: ${join(out, 'contact.html')}`)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main()
