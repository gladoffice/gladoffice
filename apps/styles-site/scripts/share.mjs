// SPDX-License-Identifier: Apache-2.0
/**
 * The share pictures (docs/spec/styles-site.md, Search engines): one 1200 × 630 JPEG per page
 * and language, drawn in Chromium from the cards of src/lib/share.mjs and kept in
 * .cache/share/<name>.jpg; a card already drawn is never drawn again (its name is its content).
 * No AI: a style's own picture, name, colours and face, and the GladOffice logo. Pictures come
 * from the repository's picture library and faces from its font files, through a fake origin
 * the page's requests are answered from.
 *   node scripts/share.mjs [--limit n]
 * Run by scripts/build.mjs after the site data; `shareCards` gives the build every page's card.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gladofficeLogo } from '../../web/src/logo.ts'
import { SITE_LANGS } from '../src/lib/types.ts'
import { orderStyles } from '../src/lib/order.ts'
import { CACHE, REPO, TEMPLATES } from '../src/lib/paths.mjs'
import {
  SHARE_HEIGHT,
  SHARE_WIDTH,
  listCard,
  shareCacheFile,
  shareName,
  styleCard,
} from '../src/lib/share.mjs'

const ORIGIN = 'https://share.invalid/'
const PICTURES = join(TEMPLATES, 'assets', 'img')
const FONTS = join(REPO, 'packages', 'fonts', 'hosted')
const TOKENS = join(REPO, 'packages', 'ui', 'src', 'tokens.css')
/** each script's fallback face for what a style's face lacks, and for the lists */
const SCRIPT_FACE = {
  latin: ['Noto Sans', 'notosans'],
  zh: ['Noto Sans SC', 'notosanssc'],
  'zh-TW': ['Noto Sans TC', 'notosanstc'],
  ja: ['Noto Sans JP', 'notosansjp'],
  ko: ['Noto Sans KR', 'notosanskr'],
  ar: ['Noto Sans Arabic', 'notosansarabic'],
  he: ['Heebo', 'heebo'],
  hi: ['Noto Sans Devanagari', 'notosansdevanagari'],
  th: ['Noto Sans Thai', 'notosansthai'],
}

/**
 * Every page's card, by its file's name: each style page (all, or `GLADOFFICE_STYLES_ONLY`),
 * and Home (its further pages share it), each family (the same), each sub-category and the
 * calendar, in every language.
 * @param {import('../src/lib/types').SiteData} data
 */
export async function shareCards(data) {
  const only = process.env.GLADOFFICE_STYLES_ONLY?.split(',').map((s) => s.trim())
  const pageStyles = only?.length ? data.styles.filter((s) => only.includes(s.id)) : data.styles
  const order = orderStyles(data.styles)
  const subs = [...new Set(order.map((s) => s.category))]
  /** @type {Map<string, import('../src/lib/share.mjs').ShareCard>} */
  const cards = new Map()
  const add = (card) => cards.set(shareName(card), card)
  for (const lang of SITE_LANGS) {
    const s = (await import(`../src/i18n/${lang}.ts`)).default
    add(listCard(lang, s.homeTitle, order))
    add(listCard(lang, s.calendarTitle, order))
    for (const family of data.browse[lang].families) {
      const styles = order.filter((st) => st.family === family.id)
      if (styles.length) add(listCard(lang, family.name, styles))
    }
    for (const sub of subs) {
      const styles = order.filter((st) => st.category === sub)
      add(listCard(lang, styles[0].subcategory[lang], styles))
    }
    for (const style of pageStyles) add(styleCard(style, lang))
  }
  return cards
}

const escape = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** `@font-face` rules for a hosted family's faces nearest `weight`, from the fake origin */
function faces(family, slug, weight) {
  const file = join(FONTS, slug, 'faces.json')
  if (!existsSync(file)) return ''
  const list = JSON.parse(readFileSync(file, 'utf8'))
  const normal = list.faces.filter((f) => !f.italic)
  const near = [...normal].sort(
    (a, b) => Math.abs(a.weight[0] - weight) - Math.abs(b.weight[0] - weight),
  )[0]?.weight
  return normal
    .filter((f) => near && f.weight.join('-') === near.join('-'))
    .map((f) => {
      const [lo, hi] = f.weight
      const range = f.r === undefined ? '' : `unicode-range:${list.ranges[f.r]};`
      return `@font-face{font-family:${JSON.stringify(family)};font-weight:${lo === hi ? lo : `${lo} ${hi}`};src:url("${ORIGIN}font/${slug}/${f.file}") format("woff2");${range}}`
    })
    .join('\n')
}

/** the page a card is drawn on */
export function cardHtml(card, fontSlugs) {
  const [fallback, fallbackSlug] = SCRIPT_FACE[card.script] ?? SCRIPT_FACE.latin
  const own = card.font && fontSlugs[card.font.family]
  const css = [
    readFileSync(TOKENS, 'utf8'),
    faces(fallback, fallbackSlug, 700),
    own ? faces(card.font.family, own, card.font.weight) : '',
  ].join('\n')
  const face = `${card.font ? `${JSON.stringify(card.font.family)}, ` : ''}${JSON.stringify(fallback)}, sans-serif`
  const picture = (name) => `${ORIGIN}img/${encodeURIComponent(name)}`
  const lang = card.script === 'latin' ? 'en' : card.script
  const style = card.kind === 'style'
  const c = card.colours
  return `<!doctype html><html lang="${lang}" dir="${lang === 'ar' || lang === 'he' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><style>${css}
html,body{margin:0;width:${SHARE_WIDTH}px;height:${SHARE_HEIGHT}px;overflow:hidden}
body{display:grid;grid-template-columns:${style ? '480px 720px' : '520px 680px'};font-family:${face};
  background:${style ? c.ground : 'var(--brand-paper)'};color:${style ? c.text : 'var(--brand-navy)'}}
.panel{display:flex;flex-direction:column;justify-content:space-between;padding:52px 48px 56px;min-width:0}
.logo{align-self:flex-start;display:flex;padding:12px 18px;border-radius:999px;background:var(--brand-paper)}
.gladoffice-logo{height:38px;width:auto}
.gladoffice-logo-ring{stroke:var(--brand-ring)}.gladoffice-logo-smile{stroke:var(--brand-smile)}
.gladoffice-logo-word{fill:var(--brand-wordmark)}
h1{margin:0;font-weight:${card.font?.weight ?? 700};line-height:1.04;overflow-wrap:break-word;
  hyphens:auto;letter-spacing:-0.01em;text-wrap:balance}
.rule{width:96px;height:8px;margin-top:22px;background:${style ? c.primary : 'var(--brand-sky)'};border-radius:4px}
.pictures{position:relative;overflow:hidden}
.pictures img{display:block;width:100%;height:100%;object-fit:cover}
.mosaic{display:grid;grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(2,1fr);gap:6px;padding:6px;box-sizing:border-box}
</style></head><body>
<div class="panel"><div class="logo">${gladofficeLogo}</div><div><h1>${escape(card.title)}</h1><div class="rule"></div></div></div>
<div class="pictures${style ? '' : ' mosaic'}">${card.pictures.map((p) => `<img src="${picture(p)}" alt="">`).join('')}</div>
</body></html>`
}

/** Shrinks the title until it fits the panel. */
function fitTitle() {
  const h1 = document.querySelector('h1')
  const panel = document.querySelector('.panel')
  let size = 84
  h1.style.fontSize = `${size}px`
  const room = () =>
    panel.clientHeight - 52 - 56 - document.querySelector('.logo').offsetHeight - 40
  while (size > 30 && (h1.scrollWidth > h1.clientWidth + 1 || h1.offsetHeight > room())) {
    size -= 4
    h1.style.fontSize = `${size}px`
  }
}

/** Draws every card not in the cache yet. */
export async function renderShares(cards, { limit = Infinity } = {}) {
  const todo = [...cards].filter(([name]) => !existsSync(shareCacheFile(CACHE, name)))
  if (!todo.length) return 0
  mkdirSync(join(CACHE, 'share'), { recursive: true })
  const data = JSON.parse(readFileSync(join(CACHE, 'site-data.json'), 'utf8'))
  const fontSlugs = Object.fromEntries(Object.entries(data.fonts).map(([f, v]) => [f, v.slug]))
  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  let done = 0
  const jobs = todo.slice(0, limit)
  const worker = async () => {
    const page = await browser.newPage({ viewport: { width: SHARE_WIDTH, height: SHARE_HEIGHT } })
    await page.route(`${ORIGIN}**`, (route) => {
      const path = decodeURIComponent(new URL(route.request().url()).pathname)
      const file = path.startsWith('/img/')
        ? join(PICTURES, path.slice(5))
        : path.startsWith('/font/')
          ? join(FONTS, path.slice(6))
          : undefined
      if (!file || !existsSync(file)) return route.fulfill({ status: 404 })
      return route.fulfill({ path: file, headers: { 'Access-Control-Allow-Origin': '*' } })
    })
    // the cards are drawn on the fake origin, so their pictures and faces are its own
    await page.goto(`${ORIGIN}card.html`).catch(() => {})
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const [name, card] = job
      await page.setContent(cardHtml(card, fontSlugs), { waitUntil: 'load' })
      await page.evaluate(async () => {
        await document.fonts.ready
        await Promise.all([...document.images].map((img) => img.decode().catch(() => {})))
      })
      await page.evaluate(fitTitle)
      await page.evaluate(() => document.fonts.ready)
      writeFileSync(
        shareCacheFile(CACHE, name),
        await page.screenshot({ type: 'jpeg', quality: 82 }),
      )
      if (++done % 500 === 0) console.log(`share pictures: ${done} of ${todo.length}`)
    }
    await page.close()
  }
  try {
    await Promise.all(Array.from({ length: 4 }, worker))
  } finally {
    await browser.close()
  }
  return done
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2)
  const at = args.indexOf('--limit')
  const limit = at >= 0 ? Number(args[at + 1]) : Infinity
  const data = JSON.parse(readFileSync(join(CACHE, 'site-data.json'), 'utf8'))
  const cards = await shareCards(data)
  const drawn = await renderShares(cards, { limit })
  console.log(`share pictures: ${cards.size} cards, ${drawn} drawn`)
}
