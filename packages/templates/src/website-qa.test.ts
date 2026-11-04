// SPDX-License-Identifier: MIT
// The website template QA scan on synthetic pages (docs/spec/quality.md, Website template QA scan)
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, type Browser } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  gapChecks,
  idleFindings,
  menuChecks,
  parallaxFindings,
  scanPage,
  structureFindings,
} from '../tools/website-qa.mjs'
import { gapFindings, menuFindings, narrowFindings } from '../tools/website-qa-core.mjs'

type Finding = { kind: string; id: string; width: number; scheme?: string; state?: string }

const dir = mkdtempSync(join(tmpdir(), 'website-qa-'))
let browser: Browser

/** a page like the export's: elements carry `data-el-id` and `data-el-type` */
function page(name: string, css: string, body: string): string {
  const file = join(dir, `${name}.html`)
  writeFileSync(
    file,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;font:18px/1.4 sans-serif;background:#fff;color:#111}section{padding:40px}${css}</style></head><body>${body}</body></html>`,
  )
  return pathToFileURL(file).href
}

const scan = async (url: string, opts = {}): Promise<Finding[]> =>
  await scanPage(browser, url, { label: 'p', ...opts })

beforeAll(async () => {
  browser = await chromium.launch()
})
afterAll(async () => {
  await browser?.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('website QA scan', () => {
  it('finds a hover block that covers a button text', async () => {
    const url = page(
      'hover',
      '.b{position:relative;display:inline-block;padding:14px 20px;background:#1d3557;color:#fff}.b::after{content:"";position:absolute;inset:0;background:#e63946;opacity:0}.b:hover::after{opacity:1}',
      '<section><a href="#x" class="b" data-el-id="book" data-el-type="text"><div>Book a table</div></a></section>',
    )
    const f = await scan(url)
    const hits = f.filter((x) => x.id === 'book' && /^hover-(covers|hides)-text$/.test(x.kind))
    expect(hits.map((x) => x.state)).toContain('hover')
    expect(hits.some((x) => x.state === 'focus')).toBe(false)
  }, 120_000)

  it('finds text drawn in its own background colour, in the dark scheme only', async () => {
    const url = page(
      'same',
      '.card{background:#f1e9d2;color:#2b2b2b;padding:20px}@media (prefers-color-scheme:dark){.card{background:#222;color:#232323}}',
      '<section><div class="card"><div data-el-id="lede" data-el-type="text"><span>Doors open at seven</span></div></div></section>',
    )
    const f = await scan(url, { hover: false })
    const same = f.filter((x) => x.id === 'lede' && x.kind === 'same-colour')
    expect(same.map((x) => x.scheme)).toEqual(['dark'])
  }, 120_000)

  it('finds a text flush to a side of a right-to-left page (rtl-edge)', async () => {
    const url = page(
      'rtl-edge',
      'body{direction:rtl}section{padding:40px 0 40px 80px}.ok{padding:0 40px}',
      '<section><div data-el-id="brand" data-el-type="text"><span>ساحة اللعب</span></div><div class="ok" data-el-id="body" data-el-type="text"><span>نادٍ خيالي للألعاب</span></div></section>',
    )
    const f = (await scan(url, { hover: false, structure: false, idle: false })).filter(
      (x) => x.kind === 'rtl-edge',
    )
    // the same at 390 px is listed once
    expect(f.map((x) => [x.id, x.width])).toEqual([['brand', 1280]])
    expect((f[0] as Finding & { side?: string }).side).toBe('start')
  }, 120_000)

  it('finds a picture lost at 320 px, and lists deliberate phone hiding apart', async () => {
    const png =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    const url = page(
      'lost',
      'img{display:block;width:200px;height:120px}@media (max-width:360px){.gone{display:none}}@media (max-width:639px){.phone-off{display:none}}',
      `<section><img class="gone" src="${png}" alt="" data-el-id="hero-pic" data-el-type="image"><img class="phone-off" src="${png}" alt="" data-el-id="deco-pic" data-el-type="image"></section>`,
    )
    const f = await scan(url, {
      hover: false,
      deliberate: new Map([['deco-pic', 'hidden at phone']]),
    })
    expect(f.find((x) => x.id === 'hero-pic')?.kind).toBe('lost-at-320')
    expect(f.find((x) => x.id === 'deco-pic')?.kind).toBe('lost-deliberate')
  }, 120_000)

  it('measures a sticky tab bar where it is drawn: no cover, overlap or contrast findings from the bar over the first screen', async () => {
    // an app screen: the button sits where the bar is drawn on the first screen (800 px tall
    // at 390 and 320 px), the bar is stuck to the window's bottom; one bar label is dim (real)
    const url = page(
      'pinned',
      '.top{height:660px}.cta{display:block;padding:12px 20px;background:#fff;color:#111;font-size:20px}.rest{height:900px}' +
        'nav{position:sticky;bottom:0;display:flex;height:64px;background:#111}nav a{flex:1;padding:20px 0;text-align:center;color:#fff;font-size:16px}nav a.dim{color:#555}',
      '<section class="top"></section><a href="#go" class="cta" data-el-id="cta" data-el-type="text"><span>Book your table now</span></a><div class="rest"></div>' +
        '<nav><a href="#1" data-el-id="tab-home" data-el-type="text"><span>Home</span></a><a href="#2" data-el-id="tab-menu" data-el-type="text"><span>Menu</span></a><a href="#3" class="dim" data-el-id="tab-dim" data-el-type="text"><span>Saved</span></a></nav>',
    )
    const f = await scan(url, { hover: false, structure: false, idle: false, menu: false, gap: false })
    const fake = f.filter(
      (x) =>
        /^(lost|lost-at-320|overlap-text|overlap-picture|same-colour|low-contrast)$/.test(x.kind) &&
        x.id !== 'tab-dim',
    )
    expect(fake).toEqual([])
    // the bar's own dim label stays a finding
    expect(f.some((x) => x.id === 'tab-dim' && x.kind === 'low-contrast')).toBe(true)
  }, 120_000)

  it('never compares a fixed or sticky box with the page for overlap', () => {
    const t = (id: string, y: number, pinned = false) => ({
      id,
      type: 'text',
      vis: true,
      x: 0,
      y,
      w: 200,
      h: 30,
      ink: [{ x: 0, y, w: 200, h: 30 }],
      fontSize: 16,
      ...(pinned ? { pinned: true } : {}),
    })
    const lay = (vw: number, els: object[]) => ({ vw, sw: vw, els, targets: [] })
    const wide = lay(1280, [t('cta', 100), t('tab', 800, true), t('a', 200), t('b', 300)])
    const narrow = lay(320, [t('cta', 740), t('tab', 740, true), t('a', 400), t('b', 410)])
    const f = narrowFindings(wide, lay(390, narrow.els), narrow)
    expect(f.filter((x: { kind: string }) => x.kind === 'overlap-text').map((x: { id: string }) => x.id)).toEqual(['a'])
  })

  it('judges clipping by the glyphs: a display numeral whose line box overflows is whole, a cut one is not', async () => {
    const url = page(
      'numeral',
      '.n{font:700 72px/0.75 sans-serif}@media (max-width:400px){.row{overflow:hidden;height:54px}.cut{overflow:hidden;height:30px}.side{overflow:hidden;width:40px}}',
      '<section><div class="row"><div class="n" data-el-id="num-whole" data-el-type="text"><span>12</span></div></div>' +
        '<div class="cut"><div class="n" data-el-id="num-cut" data-el-type="text"><span>12</span></div></div>' +
        '<div class="side"><div class="n" data-el-id="num-side" data-el-type="text"><span>12</span></div></div></section>',
    )
    const f = (await scan(url, { hover: false, structure: false, idle: false, menu: false, gap: false })).filter(
      (x) => x.kind === 'text-clipped',
    )
    expect(f.map((x) => x.id).sort()).toEqual(['num-cut', 'num-side'])
  }, 120_000)

  describe('structure and idle motion (docs/spec/quality.md, Structure, Idle motion)', () => {
    const kinds = (fs: { kind: string; id: string | null }[], kind: string) =>
      fs.filter((f) => f.kind === kind).map((f) => f.id)

    it('finds an SVG that only draws a rectangle, not a star', async () => {
      const url = page(
        'svg',
        '',
        '<section><div data-el-id="box" style="width:200px;height:80px"><div style="width:100%;height:100%"><svg viewBox="0 0 100 100" preserveAspectRatio="none" style="width:100%;height:100%"><path d="M12,0H88Q100,0 100,12V88Q100,100 88,100H12Q0,100 0,88V12Q0,0 12,0Z" fill="#f00"/></svg></div></div>' +
          '<div data-el-id="star" style="width:80px;height:80px"><svg viewBox="0 0 100 100" style="width:100%;height:100%"><path d="M50,0L61,35L98,35L68,57L79,91L50,70L21,91L32,57L2,35L39,35Z" fill="#00f"/></svg></div></section>',
      )
      const f = await structureFindings(browser, url)
      expect(kinds(f, 'svg-simple-shape')).toEqual(['box'])
    }, 120_000)

    it('finds a link smaller than its button and a hover off the link, not a button that is the link', async () => {
      const url = page(
        'button',
        'a:hover{text-decoration:underline}.btn{position:relative;width:300px;height:60px;padding:20px;box-sizing:border-box}',
        '<section><div data-el-id="btn" class="btn"><div data-el-id="bg" style="position:absolute;inset:0;background:#123"><div data-motion-part="hover-fill" data-for="label"></div></div><a data-el-id="label" href="#x" style="position:relative;color:#fff">Go</a></div>' +
          '<a data-el-id="whole" href="#y" class="btn" style="display:block;background:#123;color:#fff;margin-top:20px">Book</a></section>' +
          '<script>var TIMELINE={auto:[],clicks:[],hover:[{id:"label",effect:"hover-fill",duration:160,delay:0,kind:"hover"}]}</script>',
      )
      const f = await structureFindings(browser, url)
      expect(kinds(f, 'link-smaller-than-button')).toEqual(['label'])
      expect(kinds(f, 'hover-off-link')).toEqual(['label'])
    }, 120_000)

    it('finds nested interactive elements and links whose hover changes nothing', async () => {
      const url = page(
        'nested',
        '.u{text-decoration:none}.u:hover{text-decoration:underline}',
        '<section><a data-el-id="card" href="#a">Card <button data-el-id="buy">Buy</button></a>' +
          '<p><a data-el-id="plain" href="#b" style="text-decoration:none;color:#111">Plain</a></p>' +
          '<p><a data-el-id="under" class="u" href="#c" style="color:#111">Underlined</a></p>' +
          // a link on a run of text in a sentence
          '<p data-el-id="contact" data-el-type="text">Write to <a data-run href="mailto:a@b.example" style="text-decoration:none;color:#111">a@b.example</a> today</p></section>',
      )
      const f = await structureFindings(browser, url)
      expect(kinds(f, 'nested-interactive')).toEqual(['buy'])
      expect(kinds(f, 'link-without-hover')).toContain('plain')
      expect(kinds(f, 'link-without-hover')).not.toContain('under')
      expect(kinds(f, 'link-without-hover')).toContain('contact@run')
    }, 120_000)

    it('finds a button label off the centre of its button and counts buttons with no link', async () => {
      const btn =
        'display:flex;flex-direction:column;width:240px;height:68px;box-sizing:border-box;background:#183d48;color:#fff;margin:10px;text-decoration:none'
      const url = page(
        'centre',
        '',
        // the label at the top of the button (padding above it only), and one centred
        `<section><a data-el-id="top" href="#a" style="${btn};padding:8px 14px 0"><div data-el-id="t1" data-el-type="text"><div style="text-align:center">Reserve</div></div></a>` +
          `<a data-el-id="mid" href="#b" style="${btn};justify-content:center;padding:0 14px"><div data-el-id="t2" data-el-type="text"><div style="text-align:center">Reserve</div></div></a>` +
          `<button type="button" data-el-id="cart" style="${btn};justify-content:center;border:0;font:inherit"><div data-el-id="t3" data-el-type="text"><div style="text-align:center">Add to cart</div></div></button></section>`,
      )
      const f = await structureFindings(browser, url)
      expect(kinds(f, 'button-label-off-centre')).toEqual(['top'])
      expect(kinds(f, 'button-without-link')).toEqual(['cart'])
    }, 120_000)

    it('finds a card that answers on its title only, not one whose link is stretched over it', async () => {
      const card = (id: string, stretch: boolean) =>
        `<div data-el-id="${id}" data-el-type="group" style="position:relative;width:300px;margin:10px"><div data-el-type="image" data-el-id="${id}-pic" style="width:300px;height:300px;background:#a96"></div>` +
        `<a data-el-id="${id}-name" data-el-type="text" href="#${id}" ${stretch ? 'class="s"' : ''} style="color:#111">Linen Tea Towel</a><div data-el-type="text" data-el-id="${id}-note">Washed linen</div></div>`
      const url = page(
        'card',
        '.s::after{content:"";position:absolute;inset:0}',
        `<section style="display:flex">${card('title-only', false)}${card('whole', true)}</section>`,
      )
      const f = await structureFindings(browser, url)
      expect(kinds(f, 'card-partly-linked')).toEqual(['title-only'])
    }, 120_000)

    it('takes no tab bar or page-wide header for a button of its links', async () => {
      const tab = (id: string) =>
        `<a data-el-id="${id}" data-el-type="text" href="#${id}" style="display:block;width:80px;padding:20px 0;color:#fff;text-align:center">${id}</a>`
      const url = page(
        'bars',
        'a:hover{text-decoration:underline}',
        `<section><div data-el-id="tabs" data-el-type="group" style="display:flex;justify-content:space-around;width:480px;height:64px;background:#123">${tab('home')}${tab('shop')}${tab('saved')}${tab('me')}</div>` +
          '<div data-el-id="header" data-el-type="group" style="height:88px;background:#123"><a data-el-id="brand" data-el-type="text" href="#top" style="display:inline-block;color:#fff">Brand</a></div></section>',
      )
      const f = await structureFindings(browser, url)
      expect(kinds(f, 'link-smaller-than-button')).toEqual([])
    }, 120_000)

    it('takes no section with a call-to-action button or frame of several cards for a partly linked card', async () => {
      const pic = (id: string) => `<div data-el-type="image" data-el-id="${id}" style="width:200px;height:200px;background:#a96"></div>`
      const card = (id: string) =>
        `<div data-el-id="${id}" data-el-type="group" style="width:220px">${pic(`${id}-pic`)}<a data-el-id="${id}-name" data-el-type="text" href="#shop" style="color:#111">Tea towel</a></div>`
      const url = page(
        'sections',
        '',
        // a screen's content: picture, text and one button (the link holds its painted plate)
        `<section><div data-el-id="content" data-el-type="group" style="width:480px">${pic('hero')}<div data-el-type="text" data-el-id="lede">Fresh boxes every week</div>` +
          '<a data-el-id="cta" data-el-type="group" href="#box" style="display:block;position:relative;width:340px;height:52px"><div data-el-id="cta-plate" data-el-type="shape" style="position:absolute;inset:0;background:#2a6"></div><div data-el-type="text" data-el-id="cta-label" style="position:relative">Open the box</div></a></div>' +
          // a collection: two cards, each answering on its title only (both found, the frame not)
          `<div data-el-id="shelf" data-el-type="group" style="display:flex;gap:20px;width:480px">${card('one')}${card('two')}</div></section>`,
      )
      const f = await structureFindings(browser, url)
      expect(kinds(f, 'card-partly-linked').sort()).toEqual(['one', 'two'])
    }, 120_000)

    it('sees a hover that plays on the card around its link, not a card that never changes', async () => {
      const card = (id: string, link: string) =>
        `<div data-el-id="${id}" data-el-type="group" style="position:relative;width:300px;height:120px;background:#eee"><a data-el-id="${link}" data-el-type="text" href="#${link}" style="text-decoration:none;color:#111">${link}</a></div>`
      const url = page(
        'cards',
        // the runtime plays the card's lift while its link is hovered
        '[data-el-id="lifted"]:has(a:hover){filter:drop-shadow(0 8px 13px rgba(0,0,0,.27))}',
        `<section>${card('lifted', 'go')}${card('still', 'stay')}</section>` +
          '<script>var TIMELINE={auto:[],clicks:[],hover:[{id:"lifted",effect:"hover-lift",duration:160,delay:0,kind:"hover",on:["go"]},{id:"still",effect:"hover-lift",duration:160,delay:0,kind:"hover",on:["stay"]}]}</script>',
      )
      const f = await structureFindings(browser, url)
      expect(kinds(f, 'link-without-hover')).not.toContain('go')
      expect(kinds(f, 'link-without-hover')).toContain('stay')
    }, 120_000)

    it('passes a row or a frame part moved by its one link\'s hover, not one in a frame of several links', async () => {
      const band = (id: string, ground: string, inner: string) =>
        `<div data-el-id="${id}" data-el-type="group" style="position:relative;height:120px"><div data-el-id="${ground}" data-el-type="shape" style="position:absolute;left:0;right:0;top:60px;height:60px;background:#123"></div>${inner}</div>`
      const url = page(
        'rows',
        'a:hover{text-decoration:underline}',
        '<section><div data-el-id="row" data-el-type="group" style="width:1200px;height:90px;display:flex;gap:20px"><div data-el-type="image" data-el-id="row-pic" style="width:90px;height:90px;background:#a96"></div><div data-el-type="text" data-el-id="row-t">Hill tomatoes</div><a data-el-id="view" data-el-type="text" href="#box">View box</a></div>' +
          band('band', 'ground', '<a data-el-id="brand" data-el-type="text" href="#top">Brand</a>') +
          band('band2', 'ground2', '<a data-el-id="logo" data-el-type="text" href="#top">Logo</a> <a data-el-id="shop" data-el-type="text" href="#shop">Shop</a>') +
          '</section><script>var TIMELINE={auto:[],clicks:[],hover:[{id:"row",effect:"hover-lift",duration:200,delay:0,kind:"hover",on:["view"]},{id:"ground",effect:"tap-press",duration:120,delay:0,kind:"hover",on:["brand"]},{id:"ground2",effect:"tap-press",duration:120,delay:0,kind:"hover",on:["logo"]}]}</script>',
      )
      const f = await structureFindings(browser, url)
      expect(kinds(f, 'hover-off-link')).toEqual(['ground2'])
    }, 120_000)

    it('finds a section picture that fades to the page, not one with its section colour behind', async () => {
      const fade = (id: string) =>
        `{id:"${id}",effect:"scroll-fade",duration:1000,delay:0,kind:"scroll",kf:[{o:0,opacity:1},{o:1,opacity:0.2}]}`
      const url = page(
        'fade',
        '.sec{position:relative;width:100%;height:200px}.pic{position:absolute;inset:0;background:#345}',
        '<section><div data-el-id="bare" class="sec"><div data-el-id="p1" data-el-type="image" class="pic"></div></div>' +
          '<div data-el-id="grounded" class="sec" style="background:#100d10"><div data-el-id="p2" data-el-type="image" class="pic"></div></div>' +
          // a ground shape drawn behind it in the section
          '<div data-el-id="shaped" class="sec"><div data-el-id="g3" style="position:absolute;inset:0"><div style="width:100%;height:100%;background:#f2e6cf"></div></div><div data-el-id="p3" data-el-type="image" class="pic"></div></div></section>' +
          `<script>var TIMELINE={auto:[],clicks:[],scroll:[${fade('p1')},${fade('p2')},${fade('p3')}]}</script>`,
      )
      const f = await structureFindings(browser, url)
      expect(kinds(f, 'fade-reveals-page')).toEqual(['p1'])
    }, 120_000)

    it('finds what keeps moving once the page is still', async () => {
      const url = page(
        'idle',
        '@keyframes w{from{rotate:-3deg}to{rotate:3deg}}@keyframes once{from{opacity:0}to{opacity:1}}@keyframes kb{from{scale:1}to{scale:1.1}}',
        '<section><div data-el-id="wobble" style="width:80px;height:40px;background:#123;animation:w .6s infinite alternate">x</div>' +
          '<div data-el-id="fade" style="width:80px;height:40px;background:#321;animation:once .3s both">y</div>' +
          // a single long pass (a Ken Burns) on a picture's own box: still playing, so not idle
          // motion, but the box itself moves
          '<div data-el-id="photo" data-el-type="image" style="width:200px;height:100px;background:#456;animation:kb 20s linear both"></div>' +
          // the same pass inside the picture's frame: nothing to list
          '<div data-el-id="framed" data-el-type="image" style="width:200px;height:100px;overflow:hidden"><div style="width:100%;height:100%;background:#654;animation:kb 20s linear both"></div></div></section>',
      )
      const f = await idleFindings(browser, url, { settleMs: 1500, sampleMs: 1000 })
      expect(kinds(f, 'idle-motion')).toEqual(['wobble'])
      expect(kinds(f, 'picture-box-moves')).toEqual(['photo'])
    }, 120_000)

    it('finds a declared scroll parallax that does not move over a 400 px scroll (parallax-static)', async () => {
      const box = 'width:400px;height:300px;overflow:hidden;margin:600px 0'
      const url = page(
        'parallax',
        '',
        `<section><div data-el-id="moving" data-el-type="image" style="${box}"><div data-motion-part="picture" style="height:100%;background:#345"></div></div>` +
          `<div data-el-id="still" data-el-type="image" style="${box}"><div data-motion-part="picture" style="height:100%;background:#543"></div></div></section>` +
          '<div style="height:2000px"></div>' +
          '<script>var TIMELINE={"scroll":[{"id":"moving","effect":"scroll-parallax"},{"id":"still","effect":"scroll-parallax"}]};' +
          'var m=document.querySelector(\'[data-el-id="moving"] [data-motion-part]\');' +
          'addEventListener("scroll",function(){m.style.translate="0 "+(scrollY*0.15)+"px"})</script>',
      )
      const f = await parallaxFindings(browser, url, { settleMs: 100 })
      expect(kinds(f, 'parallax-static')).toEqual(['still'])
    }, 120_000)
  })

  describe('the collapsed nav\'s menu, opened (menu-off-screen, menu-low-contrast)', () => {
    /** a bar with a menu button at its start whose panel hangs from the button's end */
    const menu = (name: string, panel: string, link: string) =>
      page(
        name,
        `.bar{display:flex;justify-content:flex-start;padding:10px 20px;background:#153e41}details{position:relative}summary{width:44px;height:44px;display:block;list-style:none;background:#eee}nav{position:absolute;${panel}}nav a{display:block;min-height:44px;padding:10px 20px;color:${link}}`,
        '<div class="bar" data-el-id="bar"><details class="al-menu"><summary aria-label="Menu"></summary><nav><a href="#a">The festival</a><a href="#b">Plan your visit</a></nav></details></div>',
      )

    it('finds a menu panel past the window and links in the panel\'s own colour, in both schemes', async () => {
      type M = { kind: string; width: number; scheme: string; side?: string; ratio?: number }
      const f = (await menuChecks(browser, menu('menu-bad', 'right:0;top:48px;width:240px;background:#f3f6ee', '#f3f6ee'))) as M[]
      const off = f.filter((x) => x.kind === 'menu-off-screen')
      expect(off.map((x) => [x.width, x.scheme, x.side])).toEqual([
        [390, 'light, dark', 'start'],
        [320, 'light, dark', 'start'],
      ])
      const low = f.filter((x) => x.kind === 'menu-low-contrast')
      expect(low.map((x) => x.width)).toEqual([390, 320])
      expect(low[0]!.ratio).toBe(1)
    }, 120_000)

    it('passes a readable menu inside the window', async () => {
      const f = await menuChecks(browser, menu('menu-good', 'left:0;top:48px;width:240px;background:#153e41', '#f3f6ee'))
      expect(f).toEqual([])
    }, 120_000)

    it('judges an opened menu from its measurements', () => {
      const link = (x: number, fg: string) => ({ text: 'A', box: { x, y: 60, w: 200, h: 44 }, fg, bg: '#ffffff', reached: x >= 0, offscreenY: false })
      expect(menuFindings({ vw: 320, vh: 800, panel: { x: 100, y: 50, w: 200, h: 100 }, scrolls: false, id: 'n', links: [link(100, '#111111')] })).toEqual([])
      const f = menuFindings({ vw: 320, vh: 800, panel: { x: 180, y: 50, w: 200, h: 100 }, scrolls: false, id: 'n', links: [link(180, '#dddddd')] })
      expect(f.map((x: { kind: string }) => x.kind)).toEqual(['menu-off-screen', 'menu-low-contrast'])
    })
  })

  describe('empty space in a section (gap-too-large)', () => {
    it('finds a gap far larger than the type around it, and leaves a designed break before a heading', async () => {
      const t = (id: string, px: number, mt: number) =>
        `<div data-el-id="${id}" data-el-type="text" style="font-size:${px}px;margin-top:${mt}px">${id}</div>`
      const url = page(
        'gap',
        '.al-page>section{padding:40px}',
        '<div class="al-page" data-artboard-page><section data-el-id="s">' +
          t('h', 40, 0) + t('step1', 18, 40) + t('step2', 18, 138) + t('body', 18, 20) + t('next', 30, 230) + t('more', 18, 20) +
          '</section></div>',
      )
      const f = await gapChecks(browser, url)
      expect(f.map((x) => x.text)).toEqual(['step1 → step2'])
    }, 120_000)

    it('measures gaps across the whole section: a tall block beside closes them', () => {
      const b = (id: string, y: number, h: number, fontSize = 18) => ({ id, type: 'text', y, h, fontSize })
      const s = { id: 's', y: 0, h: 2000, blocks: [b('a', 0, 20), b('c', 400, 20)] }
      expect(gapFindings([s]).map((x: { gap: number }) => x.gap)).toEqual([380])
      expect(gapFindings([{ ...s, blocks: [...s.blocks, b('side', 10, 380, 0)] }])).toEqual([])
    })
  })
})
