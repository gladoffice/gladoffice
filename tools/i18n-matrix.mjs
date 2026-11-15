#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * The 21-language layout matrix (docs/spec/quality.md, Language layout matrix).
 *
 * Opens Home, the command palette, About, AI settings, the About page and every editor
 * (with its toolbar or ribbon and one main dialog) in each interface language, on a desktop
 * (1280×800) and phones (390×844, 320×640), in Chromium against a running build, and reports:
 *
 *   clipped     text cut off by its own box or a clipping parent
 *   spills      text running out of its control (overflow visible)
 *   ellipsis    text shortened with an ellipsis and no title or aria-label to read it all
 *   overlap     two controls drawn over each other
 *   offscreen   a control outside the window, with no scrolling parent to reach it
 *   hscroll     the page (or an editor's frame) scrolls sideways
 *   untranslated  English left in a non-English interface (dictionary keys when known)
 *   script      text in a script the language does not use
 *   direction   `dir` or the mirrored layout is wrong for the language
 *
 * Writes <out>/report.json, <out>/index.html (a contact sheet grouped by language) and
 * <out>/shots/<lang>/<viewport>-<screen>.jpg.
 *
 *   node tools/i18n-matrix.mjs --url http://127.0.0.1:4240 --out <dir>
 *        [--langs en,ar] [--viewports desktop,phone,phone320] [--screens home,docs] [--jobs 3]
 *
 * English always runs first: its visible strings are the reference for untranslated text.
 * Exit code 0; the report is the result.
 */
// inspect() and the init script run in the page
/* global document, window, location, getComputedStyle, HTMLElement */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { ALLOW_FILE, dictionaries } from './i18n-untranslated.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

const LANGS = [
  'en', 'fr', 'zh', 'zh-TW', 'de', 'es', 'ja', 'ko', 'pt', 'it', 'ru',
  'ar', 'hi', 'id', 'vi', 'th', 'nl', 'pl', 'cs', 'ms', 'he',
] // prettier-ignore
const RTL = new Set(['ar', 'he'])
const VIEWPORTS = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  phone320: { width: 320, height: 640, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
}

const args = Object.fromEntries(
  /** @type {[string, string][]} */ (
    process.argv
      .slice(2)
      .map((a, i, all) => (a.startsWith('--') ? [a.slice(2), all[i + 1]] : null))
      .filter(Boolean)
  ),
)
const BASE = (args.url ?? 'http://127.0.0.1:4240').replace(/\/$/, '')
const OUT = resolve(args.out ?? 'i18n-matrix')
const JOBS = Math.max(1, Math.min(3, Number(args.jobs ?? 3)))
const pick = (value, all) => (value ? value.split(',').filter((v) => all.includes(v)) : all)

// ── Screens ──────────────────────────────────────────────────────────────────

/** Waits until the editor in the active tab shows its File menu. */
async function editorReady(page, kind) {
  const host = kind === 'code' || kind === 'music' ? '.editor-page' : 'iframe'
  await page
    .locator(`.editor-panel:not([hidden]) ${host}[data-editor-kind="${kind}"]`)
    .last()
    .waitFor({ timeout: 90_000 })
  await page
    .locator('.editor-panel:not([hidden]) .editor-loading')
    .waitFor({ state: 'detached', timeout: 90_000 })
  const root =
    host === 'iframe'
      ? page.frameLocator(`.editor-panel:not([hidden]) iframe[data-editor-kind="${kind}"]`).last()
      : page.locator(`.editor-panel:not([hidden]) .editor-page[data-editor-kind="${kind}"]`)
  await root.locator('.gladoffice-file-menu-trigger').first().waitFor({ timeout: 90_000 })
  return root
}

const DIALOGS = '[role="dialog"], [role="alertdialog"], dialog[open]'
const waitShown = (root, selector) =>
  root.locator(selector).filter({ visible: true }).first().waitFor({ timeout: 15_000 })

/** Focuses an island's document so its own keyboard shortcuts get the next key. */
const focusFrame = (root) =>
  root.locator('body').evaluate(() => {
    window.focus()
    document.body.tabIndex = -1
    document.body.focus()
  })

/** `?` opens the artboard's keyboard shortcuts (Slides, Design, Website). */
const shortcutsDialog = async (page, root) => {
  await focusFrame(root)
  await page.keyboard.press('?')
  await waitShown(root, DIALOGS)
}

/**
 * Each editor: `route` opens a new document; `dialog(page, root)` opens its main dialog
 * (by keyboard or a stable hook, never by a translated name) for a second shot, which
 * inspects only `scope`; `content` is document content, skipped (the user's, not the UI).
 */
const editors = {
  docs: {
    route: '/new/doc',
    kind: 'docs',
    content: '.docx-page, [contenteditable]',
    scope: DIALOGS,
    dialog: async (page, root) => {
      await root.locator('[contenteditable="true"]').first().click()
      await page.keyboard.press('Control+h')
      await waitShown(root, DIALOGS)
    },
  },
  sheets: {
    route: '/new/sheet',
    kind: 'sheets',
    content: '#univer-container canvas, [contenteditable]',
    scope: DIALOGS,
    dialog: async (page, root) => {
      await focusFrame(root)
      await page.keyboard.press('Control+1')
      await waitShown(root, DIALOGS)
    },
  },
  slides: {
    route: '/new/slides',
    kind: 'slides',
    content: '[contenteditable], [data-page-thumb] *',
    scope: DIALOGS,
    dialog: shortcutsDialog,
  },
  pdf: {
    route: '/new/pdf',
    kind: 'pdf',
    content: '[data-testid^="page-"] canvas',
    scope: '[data-testid="quicksign-dialog"]',
    dialog: async (page, root) => {
      const sign = root.getByTestId('home-quicksign')
      // on a phone the ribbon may be closed, and a group without room folds into its menu
      if (!(await sign.isVisible()) && (await root.locator('#pdf-ribbon-panel').isHidden()))
        await root.locator('.pdf-ribbon-toggle').click()
      if (!(await sign.isVisible()))
        await root
          .locator('[data-ribbon-group]')
          .filter({ has: sign })
          .locator('[data-testid^="group-menu-"]')
          .click()
      await sign.click()
      await waitShown(root, '[data-testid="quicksign-dialog"]')
    },
  },
  design: {
    route: '/new/design',
    kind: 'design',
    content: '[contenteditable], [data-page-thumb] *',
    scope: DIALOGS,
    dialog: shortcutsDialog,
  },
  website: {
    route: '/new/website',
    kind: 'design',
    content: '[contenteditable], [data-page-thumb] *',
    scope: DIALOGS,
    dialog: shortcutsDialog,
  },
  code: {
    route: '/new/md',
    kind: 'code',
    content: '.cm-content, .cm-gutters, iframe',
    scope: '.cm-panels',
    dialog: async (page, root) => {
      await root.locator('.cm-content').first().click()
      await page.keyboard.press('Control+f')
      await waitShown(root, '.cm-search')
    },
  },
  music: {
    route: '/new/music',
    kind: 'music',
    content: 'svg, canvas',
    scope: `${DIALOGS}, [role="menu"], .music-popover`,
    dialog: async (page, root) => {
      await root.locator('.music-transpose-button').click()
      await waitShown(root, `${DIALOGS}, [role="menu"], .music-popover`)
    },
  },
}

async function home(page) {
  await page.goto(`${BASE}/`)
  await page.locator('.create-card').first().waitFor({ timeout: 60_000 })
}

/** name → { open(page) → root (Page or FrameLocator), content } */
function screens() {
  const list = {
    home: { open: home, content: '.templates-section [data-strip-row] img' },
    palette: {
      open: async (page) => {
        await home(page)
        await page.keyboard.press('Control+k')
        await waitShown(page, 'dialog[open]')
      },
      scope: 'dialog[open]',
    },
    about: {
      open: async (page) => {
        await home(page)
        await page.locator('#about-button').click()
        await page.locator('#about-dialog').waitFor()
      },
      scope: '#about-dialog',
    },
    'ai-settings': {
      open: async (page) => {
        await home(page)
        await page.locator('#ai-button').click()
        await page.locator('#ai-panel *').first().waitFor()
      },
      scope: '#ai-dialog',
    },
    'about-page': {
      open: async (page) => {
        await home(page)
        await page.locator('#about-button').click()
        const href = await page.locator('#about-page-link').getAttribute('href')
        await page.goto(new URL(href, `${BASE}/`).href)
        await page.locator('h1').first().waitFor()
      },
    },
  }
  // the shared File menu, open (Code & Text uses its base look)
  list['file-menu'] = {
    kind: 'code',
    content: editors.code.content,
    scope: '.gladoffice-file-menu-panel',
    open: async (page) => {
      await page.goto(BASE + editors.code.route)
      const root = await editorReady(page, 'code')
      await root.locator('.gladoffice-file-menu-trigger').click()
      await waitShown(root, '.gladoffice-file-menu-panel')
      return root
    },
  }
  for (const [name, e] of Object.entries(editors)) {
    list[name] = {
      kind: e.kind,
      content: e.content,
      open: async (page) => {
        await page.goto(BASE + e.route)
        return editorReady(page, e.kind)
      },
    }
    if (e.dialog)
      list[`${name}-dialog`] = {
        kind: e.kind,
        content: e.content,
        scope: e.scope,
        open: async (page) => {
          await page.goto(BASE + e.route)
          const root = await editorReady(page, e.kind)
          await e.dialog(page, root)
          return root
        },
      }
  }
  return list
}

// ── In-page inspection ───────────────────────────────────────────────────────

/**
 * Runs in a frame. Returns the visible interface strings and the layout findings.
 * `content` is a selector for document content, skipped for strings and text checks.
 */
function inspect({ content, scope: scopeSelector }) {
  const dialogOnly = Boolean(scopeSelector)
  const W = window.innerWidth
  const H = window.innerHeight
  const findings = []
  const texts = []
  const describe = (el) => {
    let s = el.tagName.toLowerCase()
    if (el.id) s += `#${el.id}`
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/) : []
    if (cls[0]) s += `.${cls.slice(0, 2).join('.')}`
    return s
  }
  const label = (el) =>
    (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80)
  const tiny = (el) => {
    for (let a = el; a && a !== document.body; a = a.parentElement) {
      const r = a.getBoundingClientRect()
      if (r.width > 2 && r.height > 2) continue
      const cs = getComputedStyle(a)
      if (
        cs.display !== 'contents' &&
        (cs.overflow !== 'visible' || cs.clip !== 'auto' || cs.clipPath !== 'none')
      )
        return true
    }
    return false
  }
  const skip = (el) =>
    (content && el.closest(content)) ||
    tiny(el) ||
    el.closest(
      'textarea, input, select, svg, canvas, [aria-hidden="true"], .sr-only, script, style',
    )
  const shown = (el) => {
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < H && r.right > 0 && r.left < W
  }
  // inside a dialog shot, only the dialog counts
  const scope = dialogOnly
    ? [...document.querySelectorAll(scopeSelector)].filter(shown).pop()
    : document.body
  if (!scope) return { texts, findings, dir: null }

  const clipsX = (cs) => cs.overflowX !== 'visible'
  const clipsY = (cs) => cs.overflowY !== 'visible'
  const scrolls = (cs, axis) => /auto|scroll/.test(axis === 'x' ? cs.overflowX : cs.overflowY)

  // strings and text boxes
  // every element under the scope, open shadow roots included
  const elements = []
  const collect = (root) => {
    for (const el of root.querySelectorAll('*')) {
      elements.push(el)
      if (el.shadowRoot) collect(el.shadowRoot)
    }
  }
  if (scope.shadowRoot) collect(scope.shadowRoot)
  elements.push(scope)
  collect(scope)
  const seenText = new Set()
  for (const el of elements) {
    if (!(el instanceof HTMLElement) || skip(el) || !shown(el)) continue
    for (const attr of ['aria-label', 'title', 'placeholder']) {
      const v = el.getAttribute(attr)?.trim()
      if (v) texts.push({ text: v, attr, where: describe(el) })
    }
    const own = [...el.childNodes]
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (!own) continue
    texts.push({ text: own, attr: 'text', where: describe(el) })
    if (seenText.has(el)) continue
    seenText.add(el)
    // where the text is drawn
    const range = document.createRange()
    range.selectNodeContents(el)
    const t = range.getBoundingClientRect()
    if (!t.width) continue
    const cs = getComputedStyle(el)
    const title = () => {
      for (
        let a = /** @type {HTMLElement | null} */ (el), i = 0;
        a && i < 4;
        a = a.parentElement, i++
      )
        if (a.getAttribute('title') || a.getAttribute('aria-label')) return true
      return false
    }
    if (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) {
      if (!title())
        findings.push({
          type: 'ellipsis',
          text: own,
          where: describe(el),
          detail: `${el.scrollWidth} > ${el.clientWidth}`,
        })
      continue
    }
    // the nearest clipping box (itself or up to four ancestors, stopping at scrollers)
    let reported = false
    for (
      let a = /** @type {HTMLElement | null} */ (el), i = 0;
      a && i < 5 && a !== document.body;
      a = a.parentElement, i++
    ) {
      const acs = getComputedStyle(a)
      if (scrolls(acs, 'x') || scrolls(acs, 'y')) break
      const r = a.getBoundingClientRect()
      const over = (axis) =>
        axis === 'x'
          ? Math.max(r.left - t.left, t.right - r.right)
          : Math.max(r.top - t.top, t.bottom - r.bottom)
      const dx = clipsX(acs) ? over('x') : 0
      const dy = clipsY(acs) && (acs.webkitLineClamp === 'none' || !title()) ? over('y') : 0
      if (dx > 2 || dy > 3) {
        if (acs.textOverflow === 'ellipsis' && title()) break
        findings.push({
          type: 'clipped',
          text: own,
          where: describe(el) + (a === el ? '' : ` in ${describe(a)}`),
          detail: `${Math.round(Math.max(dx, dy))}px ${dx > 2 ? 'wide' : 'tall'}`,
        })
        reported = true
        break
      }
    }
    if (reported) continue
    // text running out of a control that does not clip
    const control = el.closest('button, a, [role="button"], [role="tab"], [role="menuitem"], label')
    if (control && control.contains(el)) {
      const r = control.getBoundingClientRect()
      const ccs = getComputedStyle(control)
      if (!clipsX(ccs) && (t.right > r.right + 2 || t.left < r.left - 2))
        findings.push({
          type: 'spills',
          text: own,
          where: describe(control),
          detail: `${Math.round(t.width)} in ${Math.round(r.width)}`,
        })
    }
  }

  // controls: overlaps and controls outside the window
  const controls = elements.filter(
    (el) =>
      el.matches(
        'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"], [role="menuitem"], [role="checkbox"], [role="radio"], [role="combobox"]',
      ) &&
      !(content && el.closest(content)) &&
      shown(el),
  )
  // the part of a box its clipping ancestors let through
  const visibleRect = (el) => {
    const b = el.getBoundingClientRect()
    let r = { left: b.left, top: b.top, right: b.right, bottom: b.bottom }
    for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const acs = getComputedStyle(a)
      if (acs.overflowX === 'visible' && acs.overflowY === 'visible') continue
      const c = a.getBoundingClientRect()
      r = {
        left: acs.overflowX === 'visible' ? r.left : Math.max(r.left, c.left),
        right: acs.overflowX === 'visible' ? r.right : Math.min(r.right, c.right),
        top: acs.overflowY === 'visible' ? r.top : Math.max(r.top, c.top),
        bottom: acs.overflowY === 'visible' ? r.bottom : Math.min(r.bottom, c.bottom),
      }
    }
    return { ...r, width: r.right - r.left, height: r.bottom - r.top }
  }
  const deepHit = (x, y) => {
    let h = document.elementFromPoint(x, y)
    while (h?.shadowRoot) {
      const inner = h.shadowRoot.elementFromPoint(x, y)
      if (!inner || inner === h) break
      h = inner
    }
    return h
  }
  const scroller = (el) => {
    for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const acs = getComputedStyle(a)
      if (
        (scrolls(acs, 'x') && a.scrollWidth > a.clientWidth) ||
        (scrolls(acs, 'y') && a.scrollHeight > a.clientHeight)
      )
        return a
    }
    return null
  }
  const topmost = []
  for (const el of controls) {
    const r = el.getBoundingClientRect()
    const v = visibleRect(el)
    if (v.width > 2 && v.height > 2) {
      const cx = Math.min(Math.max(v.left + v.width / 2, 0), W - 1)
      const cy = Math.min(Math.max(v.top + v.height / 2, 0), H - 1)
      const hit = deepHit(cx, cy)
      if (hit && (el.contains(hit) || hit.contains(el) || el.closest('label')?.contains(hit)))
        topmost.push({ el, r: v })
    }
    if (r.left < -1 || r.right > W + 1) {
      let reachable = false
      for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
        const acs = getComputedStyle(a)
        if (scrolls(acs, 'x') && a.scrollWidth > a.clientWidth) reachable = true
        if (acs.position === 'fixed' && a !== el) break
      }
      if (!reachable && r.width < W)
        findings.push({
          type: 'offscreen',
          text: label(el),
          where: describe(el),
          detail: `${Math.round(r.left)}…${Math.round(r.right)} of ${W}`,
        })
    }
  }
  for (let i = 0; i < topmost.length; i++) {
    for (let j = i + 1; j < topmost.length; j++) {
      const a = topmost[i]
      const b = topmost[j]
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue
      // content scrolling under fixed chrome (a strip under its arrow) is meant
      if (scroller(a.el) !== scroller(b.el)) continue
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left)
      const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top)
      if (w <= 4 || h <= 4) continue
      const small = Math.min(a.r.width * a.r.height, b.r.width * b.r.height)
      // a small control set inside another one (a corner button, a scroll arrow) is meant
      if (w * h < 0.2 * small || w * h > 0.95 * small) continue
      findings.push({
        type: 'overlap',
        text: `${label(a.el)} ⟷ ${label(b.el)}`,
        where: `${describe(a.el)} ⟷ ${describe(b.el)}`,
        detail: `${Math.round(w)}×${Math.round(h)}`,
      })
    }
  }
  const root = document.scrollingElement || document.documentElement
  if (!dialogOnly && root.scrollWidth > W + 1)
    findings.push({
      type: 'hscroll',
      text: '',
      where: location.pathname,
      detail: `${root.scrollWidth} > ${W}`,
    })
  if (
    dialogOnly &&
    scope !== document.body &&
    scope.scrollWidth > scope.clientWidth + 1 &&
    scrolls(getComputedStyle(scope), 'x')
  )
    findings.push({
      type: 'hscroll',
      text: label(scope).slice(0, 40),
      where: describe(scope),
      detail: `dialog ${scope.scrollWidth} > ${scope.clientWidth}`,
    })
  const trigger = document.querySelector('.gladoffice-file-menu-trigger')
  const tr = trigger && shown(trigger) ? trigger.getBoundingClientRect() : null
  return {
    texts,
    findings,
    dir: document.documentElement.dir || 'ltr',
    lang: document.documentElement.lang,
    bodyDir: getComputedStyle(document.body).direction,
    fileMenuX: tr ? (tr.left + tr.width / 2) / W : null,
  }
}

// ── Strings ──────────────────────────────────────────────────────────────────

const norm = (s) => s.replace(/\s+/g, ' ').trim()
const bare = (s) =>
  norm(s)
    .replace(/[…:.]+$/u, '')
    .replace(/^\W+|\W+$/gu, '')
const BRANDS =
  /^(GladOffice|GitHub|Claude( Code)?|OpenAI|OpenRouter|DeepSeek|Anthropic|Gemini|Google|Ollama|MCP|AI|API|PDF|SVG|PNG|JPE?G|HTML|CSS|Markdown|MIDI|MusicXML|WAV|MP3|FLAC|OK|Alpha|Beta|[A-Z0-9]{2,5}|\.?[a-z0-9]{2,5}|\d.*)$/u
/** Not interface words: key caps, encodings, chord names, version and size strings. */
const STOP =
  /^(Esc|Aa|Ctrl|Shift|Alt|Tab|UTF-8|[A-G][#b♯♭]?(m|maj|min|dim|aug|sus|add)?\d*(\/[A-G][#b♯♭]?)?|.*\d+\.\d+\.\d+.*|\d+ × \d+.*)$/u
/** Native language names (the language menu and palette list them in their own script). */
const NATIVE = /简体中文|繁體中文|日本語|한국어|Русский|العربية|עברית|हिन्दी|ไทย/gu
const SCRIPTS = {
  Cyrillic: /\p{Script=Cyrillic}/u,
  Arabic: /\p{Script=Arabic}/u,
  Hebrew: /\p{Script=Hebrew}/u,
  Devanagari: /\p{Script=Devanagari}/u,
  Thai: /\p{Script=Thai}/u,
  Han: /\p{Script=Han}/u,
  Hangul: /\p{Script=Hangul}/u,
  Kana: /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
}
const OWN_SCRIPTS = {
  ru: ['Cyrillic'], ar: ['Arabic'], he: ['Hebrew'], hi: ['Devanagari'], th: ['Thai'],
  zh: ['Han'], 'zh-TW': ['Han'], ja: ['Han', 'Kana'], ko: ['Hangul', 'Han'],
} // prettier-ignore

function stringIndex() {
  const { sets, allowed } = dictionaries()
  const byEnglish = new Map() // bare English → [{ dir, key, en }]
  const byValue = new Map() // `${lang}\u0000${norm value}` → [{ dir, key }]
  for (const set of sets) {
    for (const [key, en] of set.english) {
      const k = bare(en)
      if (!k) continue
      if (!byEnglish.has(k)) byEnglish.set(k, [])
      byEnglish.get(k).push({ set, dir: set.dir, key, en })
    }
    for (const [lang, values] of set.langs)
      for (const [key, value] of values) {
        const k = `${lang}\u0000${norm(value)}`
        if (!byValue.has(k)) byValue.set(k, [])
        byValue.get(k).push({ dir: set.dir, key, en: set.english.get(key) ?? '' })
      }
  }
  // names that are content or proper names, not interface: templates and their authors,
  // fonts, and every value ALLOW_FILE accepts in any language
  const names = new Set()
  const catalog = join(ROOT, 'packages/templates/src/catalog')
  for (const file of readdirSync(catalog).filter((f) => /^[a-z-]+\.json$/.test(f)))
    for (const t of JSON.parse(readFileSync(join(catalog, file), 'utf8'))) {
      names.add(norm(t.name ?? ''))
      names.add(norm(t.author ?? ''))
    }
  const fonts = readFileSync(join(ROOT, 'packages/ui/src/font-list.ts'), 'utf8')
  for (const m of fonts.matchAll(/'([^']{2,60})'/g)) names.add(m[1])
  for (const id of Object.keys(JSON.parse(readFileSync(join(ROOT, ALLOW_FILE), 'utf8'))))
    if (id.startsWith('*|')) names.add(norm(id.slice(2)))
  return { byEnglish, byValue, allowed, names }
}

/** English strings in a non-English screen: each with the dictionary keys behind it. */
function untranslated(lang, texts, englishSeen, index) {
  const out = new Map()
  for (const { text, attr, where } of texts) {
    // key caps follow the language's Office convention, which often keeps Ctrl or Delete
    if (where.startsWith('kbd')) continue
    const n = norm(text)
    const b = bare(n)
    if (
      !/[A-Za-z]{2}/.test(b) ||
      BRANDS.test(b) ||
      STOP.test(b) ||
      index.names.has(n) ||
      /[^\p{Script=Latin}\p{P}\p{S}\p{N}\s]/u.test(n)
    )
      continue
    // the same text is this language's own value of a key with other English: not English
    if ((index.byValue.get(`${lang}\u0000${n}`) ?? []).some((k) => norm(k.en) !== n)) continue
    const keys = index.byEnglish.get(b)
    if (keys) {
      const open = keys.filter(({ set, dir, key, en }) => {
        const value = set.langs.get(lang)?.get(key)
        return value !== undefined && norm(value) === norm(en) && !index.allowed(dir, key, en, lang)
      })
      const translated = keys.filter(({ set, key, en }) => {
        const value = set.langs.get(lang)?.get(key)
        return value !== undefined && norm(value) !== norm(en)
      })
      const allAllowed = keys.every(({ dir, key, en }) => index.allowed(dir, key, en, lang))
      if (allAllowed && !translated.length) continue
      // the language's translation equals the English word (a borrowed word): fine
      if (!open.length && keys.some(({ dir, key, en }) => index.allowed(dir, key, en, lang)))
        continue
      const kind = open.length
        ? 'not translated in the dictionary'
        : 'shown in English though translated (hard-coded or wrong key)'
      out.set(n, {
        text: n,
        attr,
        where,
        kind,
        keys: (open.length ? open : translated).slice(0, 4).map((k) => `${k.dir}|${k.key}`),
      })
    } else if (englishSeen.has(n)) {
      out.set(n, { text: n, attr, where, kind: 'hard-coded English (no dictionary key)', keys: [] })
    }
  }
  return [...out.values()]
}

function otherScripts(lang, texts) {
  const own = new Set(OWN_SCRIPTS[lang] ?? [])
  const out = new Map()
  for (const { text, where } of texts) {
    for (const [name, re] of Object.entries(SCRIPTS))
      if (!own.has(name) && re.test(text.replace(NATIVE, '')) && !out.has(text))
        out.set(text, { type: 'script', text: norm(text).slice(0, 80), where, detail: name })
  }
  return [...out.values()]
}

// ── Run ──────────────────────────────────────────────────────────────────────

async function shoot(browser, lang, viewportName, name, screen) {
  const vp = VIEWPORTS[viewportName]
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.deviceScaleFactor ?? 1,
    isMobile: vp.isMobile ?? false,
    hasTouch: vp.hasTouch ?? false,
    locale: 'en-US',
  })
  await context.addInitScript((value) => {
    try {
      if (!sessionStorage.getItem('matrix-init')) {
        sessionStorage.setItem('matrix-init', '1')
        localStorage.setItem('gladoffice-lang', value)
        localStorage.setItem('gladoffice-theme', 'light')
      }
    } catch {}
    Object.defineProperty(window, 'showOpenFilePicker', { value: undefined, configurable: true })
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true })
  }, lang)
  const page = await context.newPage()
  /** @type {{ lang: string, viewport: string, screen: string, findings: object[], texts: object[], error: string | null, shot?: string, [field: string]: unknown }} */
  const result = {
    lang,
    viewport: viewportName,
    screen: name,
    findings: [],
    texts: [],
    error: null,
  }
  try {
    await screen.open(page)
    // language packs and panels load on demand: let them arrive before reading the strings
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(700)
    const frames = [page.mainFrame(), ...page.frames().filter((f) => f !== page.mainFrame())]
    const dirs = []
    for (const frame of frames) {
      if (!frame.url().startsWith(BASE)) continue
      // only the shell and the active editor's frame
      const isEditor = frame !== page.mainFrame()
      if (isEditor) {
        const el = await frame.frameElement().catch(() => null)
        const ok =
          el &&
          (await el
            .evaluate((e) => e.matches('.editor-panel:not([hidden]) iframe[data-editor-kind]'))
            .catch(() => false))
        if (!ok) continue
      }
      const r = await frame.evaluate(inspect, {
        content: screen.content ?? null,
        scope: screen.scope ?? null,
      })
      const tag = isEditor ? 'editor' : 'shell'
      if (r.dir === null) continue
      result.findings.push(...r.findings.map((f) => ({ ...f, frame: tag })))
      result.texts.push(...r.texts)
      dirs.push({ frame: tag, ...r })
    }
    // a site page this language has none of links the English page (docs/spec/site-pages.md)
    result.englishPage =
      lang !== 'en' && dirs.some((d) => d.frame === 'shell' && /^en\b/.test(d.lang))
    if (result.englishPage) result.note = 'English page: none in this language yet'
    const want = RTL.has(lang) && !result.englishPage ? 'rtl' : 'ltr'
    for (const d of dirs) {
      if (d.dir !== want || d.bodyDir !== want)
        result.findings.push({
          type: 'direction',
          frame: d.frame,
          text: '',
          where: 'html',
          detail: `dir=${d.dir}, body ${d.bodyDir}; want ${want}`,
        })
      if (d.fileMenuX !== null && (want === 'rtl' ? d.fileMenuX < 0.5 : d.fileMenuX > 0.5))
        result.findings.push({
          type: 'direction',
          frame: d.frame,
          text: 'File',
          where: '.gladoffice-file-menu-trigger',
          detail: `File menu at ${Math.round(d.fileMenuX * 100)}% of the width`,
        })
    }
    const dir = join(OUT, 'shots', lang)
    mkdirSync(dir, { recursive: true })
    result.shot = `shots/${lang}/${viewportName}-${name}.jpg`
    await page.screenshot({ path: join(OUT, result.shot), type: 'jpeg', quality: 60 })
  } catch (error) {
    result.error = String(/** @type {Error | undefined} */ (error)?.message ?? error)
      .split('\n')[0]
      .slice(0, 300)
    try {
      mkdirSync(join(OUT, 'shots', lang), { recursive: true })
      result.shot = `shots/${lang}/${viewportName}-${name}.jpg`
      await page.screenshot({ path: join(OUT, result.shot), type: 'jpeg', quality: 60 })
    } catch {}
  } finally {
    await context.close()
  }
  return result
}

async function pool(tasks, jobs, run) {
  const results = []
  let next = 0
  await Promise.all(
    Array.from({ length: jobs }, async () => {
      while (next < tasks.length) {
        const task = tasks[next++]
        results.push(await run(task))
      }
    }),
  )
  return results
}

function dedupe(findings) {
  const seen = new Set()
  return findings.filter((f) => {
    const k = `${f.type}|${f.frame}|${f.where}|${f.text}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

async function main() {
  const langs = pick(args.langs, LANGS)
  const viewports = pick(args.viewports, Object.keys(VIEWPORTS))
  const all = screens()
  const names = pick(
    args.screens,
    Object.keys(all).flatMap((n) => [n]),
  )
  const list = Object.keys(all).filter(
    (n) => names.includes(n) || names.includes(n.replace(/-dialog$/, '')),
  )
  mkdirSync(OUT, { recursive: true })
  const index = stringIndex()
  const browser = await chromium.launch()
  const started = Date.now()
  const tasksFor = (ls) =>
    ls.flatMap((lang) => viewports.flatMap((v) => list.map((s) => ({ lang, v, s }))))
  const log = (r) =>
    console.log(
      `${r.lang.padEnd(5)} ${r.viewport.padEnd(7)} ${r.screen.padEnd(14)} ${r.error ? `ERROR ${r.error}` : `${r.findings.length} findings, ${r.texts?.length ?? 0} strings`}`,
    )
  const run = async ({ lang, v, s }) => {
    const r = await shoot(browser, lang, v, s, all[s])
    log(r)
    return r
  }
  const english = await pool(tasksFor(['en']), JOBS, run)
  const englishSeen = new Map() // screen → Set of strings
  for (const r of english) {
    const set = englishSeen.get(r.screen) ?? new Set()
    for (const t of r.texts) set.add(norm(t.text))
    englishSeen.set(r.screen, set)
  }
  const others = await pool(tasksFor(langs.filter((l) => l !== 'en')), JOBS, run)
  await browser.close()

  const results = [...(langs.includes('en') ? english : []), ...others]
  const translation = [] // per language and key
  for (const r of results) {
    r.findings = dedupe(r.findings)
    if (r.lang !== 'en' && !r.englishPage) {
      for (const u of untranslated(r.lang, r.texts, englishSeen.get(r.screen) ?? new Set(), index))
        r.findings.push({
          type: 'untranslated',
          frame: '',
          text: u.text,
          where: u.where,
          detail: u.kind,
          keys: u.keys,
        })
      r.findings.push(...otherScripts(r.lang, r.texts).map((f) => ({ ...f, frame: '' })))
    }
    // a clipped or ellipsised string that is a dictionary value: too long a translation
    for (const f of r.findings) {
      if (!['clipped', 'spills', 'ellipsis'].includes(f.type) || r.lang === 'en') continue
      const keys = index.byValue.get(`${r.lang}\u0000${norm(f.text)}`)
      if (keys) f.keys = keys.slice(0, 4).map((k) => `${k.dir}|${k.key}`)
    }
    delete r.texts
  }
  // the translation list: one row per language and key (or text, when no key is known)
  const rows = new Map()
  for (const r of results)
    for (const f of r.findings) {
      const problem =
        f.type === 'untranslated'
          ? 'untranslated'
          : f.type === 'script'
            ? 'wrong script'
            : f.keys && ['clipped', 'spills', 'ellipsis'].includes(f.type)
              ? 'too long'
              : null
      if (!problem) continue
      const ids = f.keys?.length ? f.keys : [`(no key) ${f.text}`]
      for (const id of ids) {
        const k = `${r.lang}|${problem}|${id}`
        const row = rows.get(k) ?? {
          lang: r.lang,
          problem,
          key: id,
          text: f.text,
          detail: f.detail,
          screens: [],
        }
        row.screens.push(`${r.viewport}-${r.screen}`)
        rows.set(k, row)
      }
    }
  translation.push(
    ...[...rows.values()].sort(
      (a, b) => a.lang.localeCompare(b.lang) || a.problem.localeCompare(b.problem),
    ),
  )

  const summary = {}
  for (const r of results) {
    const s = (summary[r.lang] ??= { screens: 0, errors: 0 })
    s.screens++
    if (r.error) s.errors++
    for (const f of r.findings) s[f.type] = (s[f.type] ?? 0) + 1
  }
  const report = {
    date: new Date().toISOString(),
    url: BASE,
    seconds: Math.round((Date.now() - started) / 1000),
    viewports: Object.fromEntries(viewports.map((v) => [v, VIEWPORTS[v]])),
    screens: list,
    summary,
    translation,
    results,
  }
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 1))
  writeFileSync(join(OUT, 'index.html'), html(report))
  console.log(`\n${join(OUT, 'index.html')}`)
  for (const [lang, s] of Object.entries(summary)) console.log(lang.padEnd(6), JSON.stringify(s))
}

// ── Contact sheet ────────────────────────────────────────────────────────────

const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
  )

function html(report) {
  const types = [
    'clipped',
    'spills',
    'ellipsis',
    'overlap',
    'offscreen',
    'hscroll',
    'untranslated',
    'script',
    'direction',
  ]
  const byLang = new Map()
  for (const r of report.results) {
    if (!byLang.has(r.lang)) byLang.set(r.lang, [])
    byLang.get(r.lang).push(r)
  }
  const head = `<tr><th>Language</th><th>Screens</th><th>Errors</th>${types.map((t) => `<th>${t}</th>`).join('')}</tr>`
  const rows = [...byLang.keys()]
    .map((lang) => {
      const s = report.summary[lang]
      return `<tr><td><a href="#${lang}">${lang}</a></td><td>${s.screens}</td><td>${s.errors || ''}</td>${types.map((t) => `<td>${s[t] ?? ''}</td>`).join('')}</tr>`
    })
    .join('')
  const sections = [...byLang]
    .map(([lang, rs]) => {
      const cards = rs
        .sort(
          (a, b) =>
            a.viewport.localeCompare(b.viewport) ||
            report.screens.indexOf(a.screen) - report.screens.indexOf(b.screen),
        )
        .map((r) => {
          const list = r.findings
            .slice(0, 40)
            .map(
              (f) =>
                `<li><b>${esc(f.type)}</b> ${esc(f.text)} <small>${esc(f.where)} · ${esc(f.detail)}${f.keys?.length ? ` · ${esc(f.keys.join(', '))}` : ''}</small></li>`,
            )
            .join('')
          const more =
            r.findings.length > 40 ? `<li>… ${r.findings.length - 40} more in report.json</li>` : ''
          return `<figure class="${r.viewport}"><a href="${esc(r.shot)}"><img loading="lazy" src="${esc(r.shot)}" alt="${esc(`${lang} ${r.viewport} ${r.screen}`)}"></a>
<figcaption><b>${esc(r.viewport)} · ${esc(r.screen)}</b>${r.note ? ` <small>(${esc(r.note)})</small>` : ''} — ${r.error ? `<span class="err">${esc(r.error)}</span>` : `${r.findings.length} findings`}<ul>${list}${more}</ul></figcaption></figure>`
        })
        .join('\n')
      return `<section id="${lang}"><h2>${lang}</h2><div class="grid">${cards}</div></section>`
    })
    .join('\n')
  const tr = report.translation
    .map(
      (t) =>
        `<tr><td>${esc(t.lang)}</td><td>${esc(t.problem)}</td><td><code>${esc(t.key)}</code></td><td>${esc(t.text)}</td><td>${esc([...new Set(t.screens)].join(', '))}</td></tr>`,
    )
    .join('')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Language layout matrix</title><style>
:root{--bg:#fff;--fg:#1d1d1f;--muted:#666;--line:#ddd;--err:#b00020}
@media (prefers-color-scheme:dark){:root{--bg:#161616;--fg:#eee;--muted:#aaa;--line:#333;--err:#ff7b8a}}
body{background:var(--bg);color:var(--fg);font:14px/1.4 system-ui,sans-serif;margin:0 16px 40px}
table{border-collapse:collapse;margin:8px 0 24px}td,th{border:1px solid var(--line);padding:3px 8px;text-align:left;vertical-align:top}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:16px}
figure{margin:0;border:1px solid var(--line);padding:8px}img{width:100%;height:auto;display:block}
figure.phone img,figure.phone320 img{max-width:180px}small{color:var(--muted)}.err{color:var(--err)}ul{margin:4px 0;padding-left:18px;max-height:220px;overflow:auto}
</style></head><body><h1>Language layout matrix</h1><p>${esc(report.date)} · ${esc(report.url)} · ${report.results.length} screens in ${report.seconds}s.
Types: ${types.join(', ')} (tools/i18n-matrix.mjs).</p><table>${head}${rows}</table>
<h2>Translation issues (${report.translation.length})</h2><table><tr><th>Lang</th><th>Problem</th><th>Key</th><th>Text</th><th>Screens</th></tr>${tr}</table>
${sections}</body></html>`
}

await main()
