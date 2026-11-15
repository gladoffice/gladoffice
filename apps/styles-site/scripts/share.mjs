// SPDX-License-Identifier: Apache-2.0
/**
 * The share pictures (docs/spec/styles-site.md, Search engines): one 1200 × 630 JPEG per page,
 * the same in every language, drawn in Chromium from the cards of src/lib/share.mjs and kept in
 * .cache/share/<name>.jpg; a card already drawn is never drawn again (its name is its content).
 * No AI and no text: a style's own picture, or a list's mosaic, and the GladOffice logo.
 * Pictures come from the repository's picture library through a fake origin the page's
 * requests are answered from.
 *   node scripts/share.mjs [--limit n]
 * Run by scripts/build.mjs after the site data; `shareCards` gives the build every page's card.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gladofficeLogo } from '@gladoffice/web/src/logo.ts'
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
const TOKENS = join(REPO, 'packages', 'ui', 'src', 'tokens.css')

/**
 * Every page's card, by its file's name: each style page (all, or `GLADOFFICE_STYLES_ONLY`),
 * and Home (its further pages and the calendar share it), each family (the same) and each
 * sub-category. Cards have no language, so one serves every language of a page.
 * @param {import('../src/lib/types').SiteData} data
 */
export async function shareCards(data) {
  const only = process.env.GLADOFFICE_STYLES_ONLY?.split(',').map((s) => s.trim())
  const pageStyles = only?.length ? data.styles.filter((s) => only.includes(s.id)) : data.styles
  const order = orderStyles(
    data.styles,
    data.browse.en.families.flatMap((f) => f.children.map((c) => `${f.id}/${c.id}`)),
  )
  /** @type {Map<string, import('../src/lib/share.mjs').ShareCard>} */
  const cards = new Map()
  const add = (card) => cards.set(shareName(card), card)
  add(listCard(order))
  for (const family of new Set(order.map((s) => s.family))) {
    add(listCard(order.filter((st) => st.family === family)))
  }
  for (const sub of new Set(order.map((s) => s.category))) {
    add(listCard(order.filter((st) => st.category === sub)))
  }
  for (const style of pageStyles) add(styleCard(style))
  return cards
}

/** the page a card is drawn on: its picture or mosaic, the logo on the brand's paper above it */
export function cardHtml(card) {
  const picture = (name) => `${ORIGIN}img/${encodeURIComponent(name)}`
  return `<!doctype html><html><head><meta charset="utf-8"><style>${readFileSync(TOKENS, 'utf8')}
html,body{margin:0;width:${SHARE_WIDTH}px;height:${SHARE_HEIGHT}px;overflow:hidden;background:var(--brand-paper)}
.pictures{position:absolute;inset:0}
.pictures img{display:block;width:100%;height:100%;object-fit:cover;min-width:0;min-height:0}
.mosaic{display:grid;grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(2,1fr);gap:6px;padding:6px;box-sizing:border-box}
.logo{position:absolute;top:40px;left:40px;display:flex;padding:14px 22px;border-radius:999px;background:var(--brand-paper)}
.gladoffice-logo{height:44px;width:auto}
.gladoffice-logo-ring{stroke:var(--brand-ring)}.gladoffice-logo-smile{stroke:var(--brand-smile)}
.gladoffice-logo-word{fill:var(--brand-wordmark)}
</style></head><body>
<div class="pictures${card.kind === 'style' ? '' : ' mosaic'}">${card.pictures.map((p) => `<img src="${picture(p)}" alt="">`).join('')}</div>
<div class="logo">${gladofficeLogo}</div>
</body></html>`
}

/** Draws every card not in the cache yet. */
export async function renderShares(cards, { limit = Infinity } = {}) {
  const todo = [...cards].filter(([name]) => !existsSync(shareCacheFile(CACHE, name)))
  if (!todo.length) return 0
  mkdirSync(join(CACHE, 'share'), { recursive: true })
  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  let done = 0
  const jobs = todo.slice(0, limit)
  const worker = async () => {
    const page = await browser.newPage({ viewport: { width: SHARE_WIDTH, height: SHARE_HEIGHT } })
    await page.route(`${ORIGIN}**`, (route) => {
      const path = decodeURIComponent(new URL(route.request().url()).pathname)
      const file = path.startsWith('/img/') ? join(PICTURES, path.slice(5)) : undefined
      if (!file || !existsSync(file)) return route.fulfill({ status: 404 })
      return route.fulfill({ path: file, headers: { 'Access-Control-Allow-Origin': '*' } })
    })
    // the cards are drawn on the fake origin, so their pictures are its own
    await page.goto(`${ORIGIN}card.html`).catch(() => {})
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const [name, card] = job
      await page.setContent(cardHtml(card), { waitUntil: 'load' })
      await page.evaluate(() =>
        Promise.all([...document.images].map((img) => img.decode().catch(() => {}))),
      )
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
