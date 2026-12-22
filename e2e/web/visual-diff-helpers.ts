// SPDX-License-Identifier: Apache-2.0
// Capture for visual-diff.spec.ts: a full-viewport screenshot and the computed styles of every
// visible element, each compared with a baseline recorded against another build. The usage
// note and the measured tolerance are at the top of visual-diff.spec.ts.
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fallbackFileApis } from './helpers'

export type Theme = 'light' | 'dark'
export const THEMES: Theme[] = ['light', 'dark']
export const VIEWPORTS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  // as the narrow specs: a phone-sized window with touch, not an emulated mobile browser
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true },
} as const
export type ViewportName = keyof typeof VIEWPORTS

/**
 * Per-pixel colour distance (0..1, Playwright's `threshold`) and the number of pixels that
 * may differ. Measured at the top of visual-diff.spec.ts: anti-aliasing noise needs up to
 * 0.1223; 0.15 accepts it, and every pixel beyond that distance fails.
 */
const SCREENSHOT_TOLERANCE = { threshold: 0.15, maxDiffPixels: 0 }

/** The computed properties compared for every element and every ::before / ::after. */
const PROPS = [
  ...['display', 'position', 'box-sizing', 'float', 'clear'],
  ...['margin', 'padding'].flatMap((box) =>
    ['top', 'right', 'bottom', 'left'].map((side) => `${box}-${side}`),
  ),
  ...['top', 'right', 'bottom', 'left'].flatMap((side) =>
    ['width', 'style', 'color'].map((part) => `border-${side}-${part}`),
  ),
  ...['top-left', 'top-right', 'bottom-right', 'bottom-left'].map(
    (corner) => `border-${corner}-radius`,
  ),
  ...['color', 'background-color', 'background-image', 'background-size'],
  ...['background-position', 'background-repeat', 'background-clip', 'background-origin'],
  ...['opacity', 'box-shadow', 'filter', 'backdrop-filter', 'mix-blend-mode'],
  ...['outline-style', 'outline-width', 'outline-color', 'outline-offset'],
  ...['font-family', 'font-size', 'font-weight', 'font-style', 'font-variant-numeric'],
  ...['line-height', 'letter-spacing', 'word-spacing', 'text-align', 'text-indent'],
  ...['text-decoration-line', 'text-decoration-style', 'text-decoration-color'],
  ...['text-decoration-thickness', 'text-underline-offset', 'text-transform', 'text-overflow'],
  ...['white-space', 'word-break', 'overflow-wrap', 'hyphens', 'vertical-align'],
  ...['-webkit-line-clamp', 'list-style-type', 'list-style-position'],
  ...['overflow-x', 'overflow-y', 'cursor', 'row-gap', 'column-gap'],
  ...['flex-direction', 'flex-wrap', 'flex-grow', 'flex-shrink', 'flex-basis', 'order'],
  ...['align-items', 'align-self', 'align-content', 'justify-content', 'justify-items'],
  ...['grid-template-columns', 'grid-template-rows', 'grid-auto-flow'],
  ...['grid-column-start', 'grid-column-end', 'grid-row-start', 'grid-row-end'],
  ...['z-index', 'transform', 'translate', 'rotate', 'scale', 'visibility', 'pointer-events'],
  ...['user-select', 'touch-action', 'object-fit', 'object-position', 'aspect-ratio'],
  ...['transition-property', 'transition-duration', 'transition-timing-function'],
  ...['transition-delay', 'animation-name', 'animation-duration'],
  ...['fill', 'stroke', 'stroke-width', 'accent-color', 'caret-color', 'appearance'],
  ...['scrollbar-width', 'scrollbar-color', 'scrollbar-gutter', 'resize', 'content'],
]

/**
 * Values most elements have: left out of the stored JSON to keep it small, and read back as
 * the same value, so a property missing on one side compares as this.
 */
const DEFAULTS: Record<string, string> = {
  float: 'none',
  clear: 'none',
  'box-sizing': 'border-box',
  ...Object.fromEntries(
    PROPS.filter((prop) => /^(margin|padding)-|^border-.*-(width|radius)$/.test(prop)).map(
      (prop) => [prop, '0px'],
    ),
  ),
  ...Object.fromEntries(
    PROPS.filter((prop) => /^border-.*-style$/.test(prop)).map((prop) => [prop, 'none']),
  ),
  'background-color': 'rgba(0, 0, 0, 0)',
  'background-image': 'none',
  'background-size': 'auto',
  'background-position': '0% 0%',
  'background-repeat': 'repeat',
  'background-clip': 'border-box',
  'background-origin': 'padding-box',
  opacity: '1',
  'box-shadow': 'none',
  filter: 'none',
  'backdrop-filter': 'none',
  'mix-blend-mode': 'normal',
  'outline-style': 'none',
  'outline-width': '0px',
  'outline-offset': '0px',
  'font-style': 'normal',
  'font-variant-numeric': 'normal',
  'letter-spacing': 'normal',
  'word-spacing': '0px',
  'text-indent': '0px',
  'text-decoration-line': 'none',
  'text-decoration-style': 'solid',
  'text-decoration-thickness': 'auto',
  'text-underline-offset': 'auto',
  'text-transform': 'none',
  'text-overflow': 'clip',
  'white-space': 'normal',
  'word-break': 'normal',
  'overflow-wrap': 'normal',
  hyphens: 'manual',
  'vertical-align': 'baseline',
  '-webkit-line-clamp': 'none',
  'list-style-type': 'disc',
  'list-style-position': 'outside',
  'overflow-x': 'visible',
  'overflow-y': 'visible',
  cursor: 'auto',
  'row-gap': 'normal',
  'column-gap': 'normal',
  'flex-direction': 'row',
  'flex-wrap': 'nowrap',
  'flex-grow': '0',
  'flex-shrink': '1',
  'flex-basis': 'auto',
  order: '0',
  'align-items': 'normal',
  'align-self': 'auto',
  'align-content': 'normal',
  'justify-content': 'normal',
  'justify-items': 'normal',
  'grid-template-columns': 'none',
  'grid-template-rows': 'none',
  'grid-auto-flow': 'row',
  'grid-column-start': 'auto',
  'grid-column-end': 'auto',
  'grid-row-start': 'auto',
  'grid-row-end': 'auto',
  'z-index': 'auto',
  transform: 'none',
  translate: 'none',
  rotate: 'none',
  scale: 'none',
  visibility: 'visible',
  'pointer-events': 'auto',
  'user-select': 'auto',
  'touch-action': 'auto',
  'object-fit': 'fill',
  'object-position': '50% 50%',
  'aspect-ratio': 'auto',
  'transition-property': 'all',
  'transition-duration': '0s',
  'transition-timing-function': 'ease',
  'transition-delay': '0s',
  'animation-name': 'none',
  'animation-duration': '0s',
  fill: 'rgb(0, 0, 0)',
  stroke: 'none',
  'stroke-width': '1px',
  'accent-color': 'auto',
  'caret-color': 'auto',
  appearance: 'none',
  'scrollbar-width': 'auto',
  'scrollbar-color': 'auto',
  'scrollbar-gutter': 'auto',
  resize: 'none',
  content: 'normal',
}

/** one element (or pseudo-element): a readable label, its box and its non-default styles */
interface Entry {
  /** tag, id, data-testid, role, aria-label and the start of its own text */
  l: string
  /** border box in its frame's viewport: x, y, width, height (CSS px, 2 decimals) */
  b: [number, number, number, number]
  s: Record<string, string>
}
type StyleDump = Record<string, Entry>

/**
 * The browser side: walks the document and its same-origin frames and returns every element
 * (and ::before / ::after with content) whose box meets its frame's viewport, keyed by a
 * structural path that ignores class names: `tag` + its index among siblings of that tag,
 * from <html> down, with `|` where a path enters a frame. Elements with display: none and
 * their subtrees are left out, as are the inside of SVG pictures (the <svg> itself stays)
 * and anything under [data-visual-skip] (masked in the screenshot too).
 */
function dumpStyles({ props, defaults }: { props: string[]; defaults: Record<string, string> }) {
  const out: Record<string, { l: string; b: number[]; s: Record<string, string> }> = {}
  const skipTags = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'HEAD', 'TEMPLATE', 'NOSCRIPT'])
  const round = (n: number) => Math.round(n * 100) / 100
  const sides = ['top', 'right', 'bottom', 'left']

  const styles = (cs: CSSStyleDeclaration) => {
    const s: Record<string, string> = {}
    for (const prop of props) {
      const value = cs.getPropertyValue(prop)
      if (value !== defaults[prop]) s[prop] = value
    }
    // invisible by definition: a border side's style and colour when it has no width, an
    // outline's colour and offset when it has no style, a decoration's colour when none
    for (const side of sides)
      if (cs.getPropertyValue(`border-${side}-width`) === '0px') {
        delete s[`border-${side}-style`]
        delete s[`border-${side}-color`]
      }
    if (cs.getPropertyValue('outline-style') === 'none') {
      delete s['outline-color']
      delete s['outline-width']
      delete s['outline-offset']
    }
    if (cs.getPropertyValue('text-decoration-line') === 'none') {
      delete s['text-decoration-color']
      delete s['text-decoration-style']
      delete s['text-decoration-thickness']
    }
    return s
  }

  const label = (el: Element) => {
    let text = ''
    for (const node of el.childNodes) if (node.nodeType === 3) text += node.textContent
    text = text.replace(/\s+/g, ' ').trim().slice(0, 30)
    const attr = (name: string, show: string) => {
      const value = el.getAttribute(name)
      return value ? `${show}${value.slice(0, 40)}` : ''
    }
    return [
      el.tagName.toLowerCase() + (el.id ? `#${el.id}` : ''),
      attr('data-testid', 'testid='),
      attr('role', 'role='),
      attr('aria-label', 'label='),
      text && `"${text}"`,
    ]
      .filter(Boolean)
      .join(' ')
  }

  const walk = (el: Element, key: string, win: Window) => {
    if (el.hasAttribute('data-visual-skip')) return
    const cs = win.getComputedStyle(el)
    if (cs.display === 'none') return
    const rect = el.getBoundingClientRect()
    const inView =
      cs.display === 'contents' ||
      ((rect.width > 0 || rect.height > 0) &&
        rect.right > 0 &&
        rect.bottom > 0 &&
        rect.left < win.innerWidth &&
        rect.top < win.innerHeight)
    if (inView) {
      out[key] = {
        l: label(el),
        b: [round(rect.x), round(rect.y), round(rect.width), round(rect.height)],
        s: styles(cs),
      }
      for (const pseudo of ['::before', '::after']) {
        const ps = win.getComputedStyle(el, pseudo)
        if (ps.content === 'none' || ps.content === 'normal' || ps.display === 'none') continue
        out[key + pseudo] = { l: `${label(el)} ${pseudo}`, b: [], s: styles(ps) }
      }
    }
    if (el.tagName === 'IFRAME') {
      let doc: Document | null
      try {
        doc = (el as HTMLIFrameElement).contentDocument
      } catch {
        doc = null // another origin
      }
      if (doc?.documentElement && doc.defaultView)
        walk(doc.documentElement, `${key}|html`, doc.defaultView)
      return
    }
    if (el.namespaceURI === 'http://www.w3.org/2000/svg') return
    const counts: Record<string, number> = {}
    for (const child of el.children) {
      if (skipTags.has(child.tagName)) continue
      const tag = child.tagName.toLowerCase()
      counts[tag] = (counts[tag] ?? 0) + 1
      walk(child, `${key}>${tag}${counts[tag]}`, win)
    }
  }
  walk(document.documentElement, 'html', window)
  return out
}

/** Finish every finite animation and transition, stop the endless ones, in every frame. */
function settleAnimations() {
  const frames = (doc: Document): Document[] => [
    doc,
    ...[...doc.querySelectorAll('iframe')].flatMap((frame) => {
      try {
        return frame.contentDocument ? frames(frame.contentDocument) : []
      } catch {
        return []
      }
    }),
  ]
  for (const doc of frames(document))
    for (const animation of doc.getAnimations()) {
      const timing = animation.effect?.getComputedTiming()
      if (timing && Number.isFinite(timing.endTime as number)) animation.finish()
      else animation.cancel()
    }
}

const GREY_PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOYtXgDAAPIAe7kz4/KAAAAAElFTkSuQmCC',
  'base64',
)

const inflight = new WeakMap<Page, { count: number; last: number }>()

/**
 * Set a page up for a deterministic capture: the theme and English UI in storage before the
 * first script, a fixed clock and a seeded Math.random in every frame, and a request
 * counter for `settle`. The colour scheme, time zone and locale come from `test.use`.
 */
export async function preparePage(page: Page, theme: Theme): Promise<void> {
  await fallbackFileApis(page)
  // the fixed clock fakes the idle callbacks too: their deadline has no time left, and while
  // any timer is pending each waits 50 ms or its timeout, so the editor's thumbnails drew
  // one element per wait (over 40 s in the video editor). The browser's own are kept: they
  // change no picture, only when it is drawn
  await page.addInitScript(() => {
    const idle = globalThis as unknown as Record<string, unknown>
    idle.__visualIdle = [idle.requestIdleCallback, idle.cancelIdleCallback]
  })
  await page.clock.setFixedTime(new Date('2026-06-01T09:00:00Z'))
  await page.addInitScript(() => {
    const idle = globalThis as unknown as Record<string, unknown>
    const kept = idle.__visualIdle as [typeof requestIdleCallback, typeof cancelIdleCallback]
    // a browser without idle callbacks (WebKit) keeps the clock's
    if (kept?.[0]) [globalThis.requestIdleCallback, globalThis.cancelIdleCallback] = kept
    delete idle.__visualIdle
  })
  await page.addInitScript((theme) => {
    try {
      localStorage.setItem('gladoffice.ui.theme', theme)
      localStorage.setItem('gladoffice.ui.language', 'en')
    } catch {
      // an opaque frame has no storage
    }
    // mulberry32: generated ids and any shuffling repeat from run to run
    let seed = 0x9e3779b9
    Math.random = () => {
      seed = (seed + 0x6d2b79f5) | 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }, theme)
  // every template picture is one grey pixel: a sparse build has none (and would toast about
  // them for a few seconds), a full build has them, and both then look alike
  await page
    .context()
    .route(/\/(templates|assets)\/img\//, (route) =>
      route.fulfill({ body: GREY_PIXEL, contentType: 'image/png' }),
    )
  const state = { count: 0, last: Date.now() }
  inflight.set(page, state)
  const done = () => {
    state.count = Math.max(0, state.count - 1)
    state.last = Date.now()
  }
  page.on('request', () => {
    state.count++
    state.last = Date.now()
  })
  page.on('requestfinished', done)
  page.on('requestfailed', done)
}

/**
 * Wait for no requests for half a second, for fonts, for the pictures on screen and for the
 * artboard's page thumbnails and template tiles on screen: they draw a few elements per
 * idle period and stay `visibility: hidden` until whole (PageThumbnail.svelte).
 */
export async function settle(page: Page): Promise<void> {
  const state = inflight.get(page)
  const quiet = async () => {
    if (state)
      await expect
        .poll(() => state.count === 0 && Date.now() - state.last > 500, {
          message: 'requests still running',
          timeout: 30_000,
          intervals: [100],
        })
        .toBe(true)
  }
  await quiet()
  for (const frame of page.frames()) {
    const drawn = await frame
      .evaluate(async () => {
        await document.fonts.ready
        const shown = [...document.images].filter((img) => {
          const box = img.getBoundingClientRect()
          return !img.complete && box.bottom > 0 && box.top < innerHeight && box.width > 0
        })
        const loaded = Promise.all(
          shown.map(
            (img) =>
              new Promise((done) => {
                img.addEventListener('load', done)
                img.addEventListener('error', done)
              }),
          ),
        )
        await Promise.race([loaded, new Promise((done) => setTimeout(done, 10_000))])
        // on screen: inside the window and every clipping ancestor (a phone's panel sheet
        // scrolls its tiles under its edge; a thumbnail there waits, unseen, to be drawn)
        const onScreen = (el: Element) => {
          let { top, bottom, left, right } = el.getBoundingClientRect()
          for (let up = el.parentElement; up; up = up.parentElement) {
            if (getComputedStyle(up).overflow === 'visible') continue
            const clip = up.getBoundingClientRect()
            top = Math.max(top, clip.top)
            bottom = Math.min(bottom, clip.bottom)
            left = Math.max(left, clip.left)
            right = Math.min(right, clip.right)
          }
          return (
            bottom > Math.max(0, top) &&
            top < innerHeight &&
            right > Math.max(0, left) &&
            left < innerWidth
          )
        }
        // Template tiles show their palette while waiting for fonts, before PageThumbnail mounts.
        const drawing = () =>
          [...document.querySelectorAll('.tile-render > .placeholder')].some(onScreen) ||
          [...document.querySelectorAll<HTMLElement>('[aria-hidden="true"] > div')].some(
            (inner) => inner.style.visibility === 'hidden' && onScreen(inner.parentElement!),
          )
        // 30 s in steps of 0.1 s, counted: the page's clock is fixed (preparePage), so a
        // Date.now() deadline never came and a card that never drew hung the test
        for (let step = 0; drawing() && step < 300; step++)
          await new Promise((done) => setTimeout(done, 100))
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
        return !drawing()
      })
      .catch(() => true) // a frame that went away meanwhile
    expect(drawn, `thumbnails still drawing in ${frame.url()}`).toBe(true)
  }
  await quiet()
}

/** Where a state's files live: the baseline folder for the JSON, the test output for diffs. */
const stylesBaseline = (info: TestInfo, name: string) => info.snapshotPath(`${name}.styles.json`)

/**
 * A computed value with what never paints taken out: the origin of a URL, the instance id in
 * a reference to an element of the page, custom properties
 * in a transition list, and fully transparent zero-size shadows
 * (`rgba(0, 0, 0, 0) 0px 0px 0px 0px`, the placeholders a shadow list may carry for unset
 * layers) are dropped, and an empty list reads `none`.
 */
function normalized(prop: string, raw: string): string {
  // transitions of unregistered custom properties never animate anything visible
  if (prop === 'transition-property')
    return raw
      .split(/,\s*/)
      .filter((name) => !name.startsWith('--'))
      .join(', ')
  // the two builds are served from different origins, and a reference to an element of the
  // page names it by its component's instance id ($props.id(): `recolor-c214`), a count of
  // the components mounted before it, which differs between two loads
  if (raw.includes('url('))
    return raw
      .replace(/url\("https?:\/\/[^/]+\//g, 'url("/')
      .replace(/(url\("#[^"]*?)\bc\d+\b/g, '$1c#')
  if (prop !== 'box-shadow') return raw
  const layers = raw
    .split(/,\s*(?![^()]*\))/)
    .filter((layer) => layer.trim() !== 'rgba(0, 0, 0, 0) 0px 0px 0px 0px')
  return layers.length ? layers.join(', ') : 'none'
}

/** Compare two dumps: one line per element only on one side and per property that differs. */
function compareDumps(base: StyleDump, now: StyleDump): string[] {
  // A dismissed ScreenTip stays in the DOM. Compare the tip only while it can paint,
  // including when reading baselines that recorded the hidden node and its label.
  for (const dump of [base, now]) {
    for (const [path, entry] of Object.entries(dump)) {
      if (entry.l !== 'div#ui-screentip role=tooltip' || entry.s.visibility !== 'hidden') continue
      delete dump[path]
      for (const key of Object.keys(dump))
        if (key.startsWith(path + '>') && dump[key]!.s.visibility === 'hidden') delete dump[key]
    }
  }
  const lines: string[] = []
  const value = (entry: Entry, prop: string) =>
    normalized(prop, entry.s[prop] ?? DEFAULTS[prop] ?? '')
  for (const key of Object.keys(base))
    if (!(key in now)) lines.push(`- only in the baseline: ${key} (${base[key]!.l})`)
  for (const key of Object.keys(now))
    if (!(key in base)) lines.push(`+ only in this build: ${key} (${now[key]!.l})`)
  for (const [key, was] of Object.entries(base)) {
    const is = now[key]
    if (!is) continue
    const changes: string[] = []
    const moved = was.b.join() !== is.b.join()
    if (moved) changes.push(`box: ${was.b.join(' ')} -> ${is.b.join(' ')}`)
    // An `auto` margin reads back as the space it took when the browser last laid it out,
    // which Chromium may report as 0px or as the space (the template preview's centred page
    // strip, measured: 0px -> 200px with the same boxes). A margin that matters moves the
    // element, a sibling or its parent, and those boxes are compared; so an element whose
    // own box stayed put has its margins left out (pseudo-elements have no box: kept).
    const skipMargins = !moved && was.b.length > 0
    for (const prop of new Set([...Object.keys(was.s), ...Object.keys(is.s)]))
      if (skipMargins && prop.startsWith('margin-')) continue
      else if (value(was, prop) !== value(is, prop))
        changes.push(`${prop}: ${value(was, prop)} -> ${value(is, prop)}`)
    if (changes.length)
      lines.push(`~ ${key} (${is.l})`, ...changes.map((change) => `    ${change}`))
  }
  return lines
}

/**
 * Capture a state: settle, compare the full-viewport screenshot and the computed styles
 * with the baselines (soft, so both are reported), recording them when they are missing or
 * the run updates snapshots, never under --update-snapshots=none. `mask` covers what changes
 * from run to run, in both.
 */
export async function capture(
  page: Page,
  info: TestInfo,
  name: string,
  { mask = [] }: { mask?: Locator[] } = {},
): Promise<void> {
  await settle(page)
  for (const locator of mask)
    await locator.evaluateAll((nodes) =>
      nodes.forEach((n) => n.setAttribute('data-visual-skip', '')),
    )
  // the styles, read until two reads a moment apart agree: a layout that a resize observer
  // or a timer finishes late (the template preview's page strip) is read when done
  const read = async () => {
    await page.evaluate(settleAnimations)
    return (await page.evaluate(dumpStyles, { props: PROPS, defaults: DEFAULTS })) as StyleDump
  }
  let now = await read()
  for (const until = Date.now() + 15_000; Date.now() < until;) {
    await page.waitForTimeout(300)
    const again = await read()
    const same = JSON.stringify(again) === JSON.stringify(now)
    now = again
    if (same) break
  }
  for (const locator of mask)
    await locator.evaluateAll((nodes) =>
      nodes.forEach((n) => n.removeAttribute('data-visual-skip')),
    )
  await expect.soft(page).toHaveScreenshot(`${name}.png`, {
    animations: 'disabled',
    caret: 'hide',
    mask,
    ...SCREENSHOT_TOLERANCE,
  })

  const json = JSON.stringify(now)
  writeFileSync(info.outputPath(`${name}.styles.json`), json)
  const file = stylesBaseline(info, name)
  const update = info.config.updateSnapshots
  if (update === 'all' || update === 'changed' || !existsSync(file)) {
    const missing = !existsSync(file)
    if (update === 'none') {
      expect.soft(false, `${file} is missing`).toBe(true)
      return
    }
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, json)
    if (missing && update !== 'all' && update !== 'changed')
      expect.soft(false, `${file} was missing; written as the baseline`).toBe(true)
    return
  }
  const lines = compareDumps(JSON.parse(readFileSync(file, 'utf8')) as StyleDump, now)
  if (!lines.length) return
  const report = lines.join('\n')
  writeFileSync(info.outputPath(`${name}.styles-diff.txt`), report)
  await info.attach(`${name}.styles-diff.txt`, { body: report, contentType: 'text/plain' })
  const shown = lines.slice(0, 60).join('\n')
  const more = lines.length > 60 ? `\n… ${lines.length - 60} more lines in the attachment` : ''
  expect.soft(lines.length, `computed styles differ from ${file}:\n${shown}${more}`).toBe(0)
}
