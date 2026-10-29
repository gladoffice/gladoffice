#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * TheGallery → GladOffice website templates (docs/spec/template-semantics.md, Imported
 * website templates; README.md here). From packages/templates:
 *
 *   node tools/gallery/gallery.mjs serve [--port 4188]
 *   node tools/gallery/gallery.mjs shots <site> --at 0,1800,5200 [--out dir]
 *   node tools/gallery/gallery.mjs extract <site>
 *   node tools/gallery/gallery.mjs snapshot <site> --element "<css>" --out <file.html> \
 *     [--remove "<css>,<css>"] [--note "<what the snapshot is>"]
 *   node tools/gallery/gallery.mjs build <site> [--force]
 *   node tools/gallery/gallery.mjs compare <site> [--out dir]
 *
 * The sites are read from TheGallery's checkout: --root, GLADOFFICE_GALLERY_ROOT, or a
 * `TheGallery` folder beside the repository (or beside its worktrees folder). Work files
 * (draft, report, shots) go to .cache/gallery/<site>/.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { parseArgs } from '../images/lib.mjs'
import { inlineAssetsForRender, withRenderPage, TEMPLATES_ROOT } from '../lib/browser.mjs'
import { carryCreated } from '../lib/created.mjs'
import {
  applyReplacements,
  mapLinks,
  clipToConvex,
  galleryId,
  isConvex,
  matrixScale,
  parsePath,
  polylines,
  restack,
  segmentsToShape,
  transformSegments,
} from './core.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const a = parseArgs(process.argv.slice(2))
const [command, site] = a._
const SITES = JSON.parse(readFileSync(join(here, 'sites.json'), 'utf8'))
const REPO = join(TEMPLATES_ROOT, '..', '..')

function galleryRoot() {
  const candidates = [
    a.root,
    process.env.GLADOFFICE_GALLERY_ROOT,
    join(REPO, '..', 'TheGallery'),
    join(REPO, '..', '..', 'TheGallery'),
  ].filter(Boolean)
  const found = candidates.find((p) => existsSync(join(p, 'sites')))
  if (!found) throw new Error(`TheGallery not found; pass --root (tried ${candidates.join(', ')})`)
  return resolve(found)
}

const work = (s) => {
  const dir = join(TEMPLATES_ROOT, '.cache', 'gallery', s)
  mkdirSync(dir, { recursive: true })
  return dir
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
}

/** a static server for the gallery checkout (local only; the sites load nothing remote) */
function serve(root, port = 0) {
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)
    let file = resolve(root, `.${path}`)
    if (!file.startsWith(root + sep) && file !== root) return res.writeHead(403).end()
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
    if (!existsSync(file)) return res.writeHead(404).end()
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
    res.end(readFileSync(file))
  })
  return new Promise((ok) =>
    server.listen(port, '127.0.0.1', () =>
      ok({ url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() }),
    ),
  )
}

/** Chromium with a software GL, so canvas and WebGL sites draw headless */
const launch = () =>
  chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  })

async function withSite(s, fn, { reduced = false } = {}) {
  if (!SITES.sites.includes(s)) throw new Error(`unknown site "${s}"`)
  const srv = await serve(galleryRoot(), Number(a.port ?? 0))
  const browser = await launch()
  try {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: reduced ? 'reduce' : 'no-preference',
    })
    const page = await ctx.newPage()
    const outside = []
    page.on('request', (r) => {
      if (!r.url().startsWith(srv.url) && !r.url().startsWith('data:')) outside.push(r.url())
    })
    await page.goto(`${srv.url}sites/${s}/`, { waitUntil: 'networkidle' })
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(reduced ? 800 : 2500)
    const out = await fn(page)
    if (outside.length) console.warn(`  ! requests outside the gallery: ${outside.join(', ')}`)
    return out
  } finally {
    await browser.close()
    srv.close()
  }
}

/** scroll as a reader does (wheel steps), so scroll-driven scripts see every position */
async function scrollTo(page, y) {
  let cur = await page.evaluate(() => scrollY)
  while (Math.abs(cur - y) > 1) {
    const step = Math.sign(y - cur) * Math.min(240, Math.abs(y - cur))
    await page.mouse.wheel(0, step)
    await page.waitForTimeout(40)
    const next = await page.evaluate(() => scrollY)
    if (next === cur) break
    cur = next
  }
  await page.evaluate((t) => window.scrollTo(0, t), y)
  await page.waitForTimeout(1400)
}

async function shots(s, ys, out, { prepare } = {}) {
  mkdirSync(out, { recursive: true })
  const files = []
  await withSite(s, async (page) => {
    await page.mouse.move(720, 450)
    if (prepare) {
      await page.evaluate(prepare)
      await page.waitForTimeout(800)
    }
    // where each section starts in the live layout (pinned tracks make it longer than the draft)
    const tops = await page.evaluate(() =>
      [...document.querySelectorAll('main > *, body > header, body > footer, body > section')]
        .map((el) => `${el.id || el.className || el.tagName}@${Math.round(el.getBoundingClientRect().top + scrollY)}`)
        .join(' '),
    )
    console.log(`  sections: ${tops}`)
    for (const y of ys) {
      await scrollTo(page, y)
      const file = join(out, `${s}-y${y}.png`)
      await page.screenshot({ path: file, timeout: 180_000 })
      files.push(file)
      console.log(`  ${file}`)
    }
  })
  return files
}

// ---------------------------------------------------------------- extraction (browser)

/* eslint-disable no-undef */
function collectPage() {
  const sx = scrollX
  const sy = scrollY
  const cs = (el, p) => getComputedStyle(el, p)
  const report = { pseudo: 0, backgrounds: [], filters: [], patterns: [], canvases: [], fixed: [], images: [], clip: [], stretch: [] }

  // materialise ::before/::after with a box or text as real spans, so they are measured
  const hide = document.createElement('style')
  hide.textContent =
    '[data-gx-b]::before{content:none!important}[data-gx-a]::after{content:none!important}'
  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('svg') || ['SCRIPT', 'STYLE', 'BR'].includes(el.tagName)) continue
    for (const which of ['::before', '::after']) {
      const p = cs(el, which)
      if (!p.content || p.content === 'none' || p.content === 'normal' || p.display === 'none') continue
      const span = document.createElement('span')
      for (const prop of p) {
        if (prop === 'content') continue
        try {
          span.style.setProperty(prop, p.getPropertyValue(prop))
        } catch {
          /* a property the inline style cannot take */
        }
      }
      const m = /^"(.*)"$/.exec(p.content)
      if (m && m[1]) span.textContent = m[1].replace(/\\(.)/g, '$1')
      span.dataset.gxPseudo = which
      if (which === '::before') {
        el.prepend(span)
        el.setAttribute('data-gx-b', '')
      } else {
        el.append(span)
        el.setAttribute('data-gx-a', '')
      }
      report.pseudo++
    }
  }
  document.head.append(hide)

  // sections: the children of <main> and the body's other top-level boxes
  const main = document.querySelector('main')
  const top = []
  for (const el of document.body.children) {
    if (el === main) top.push(...main.children)
    else top.push(el)
  }
  const sections = []
  const used = new Set()
  for (const el of top) {
    if (['SCRIPT', 'STYLE', 'LINK', 'TEMPLATE', 'NOSCRIPT'].includes(el.tagName)) continue
    const st = cs(el)
    const r = el.getBoundingClientRect()
    if (st.display === 'none' || r.height < 1 || r.width < 1 || r.bottom + sy <= 0) continue
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/)[0] : ''
    const base = (el.id || cls || el.tagName)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
    let key = base
    for (let n = 2; used.has(key); n++) key = `${base}-${n}`
    used.add(key)
    const fixed = st.position === 'fixed'
    const header = el.tagName === 'HEADER' || (fixed && !!el.querySelector('nav, a'))
    const backdrop = fixed && !header
    if (backdrop) report.fixed.push({ key, height: r.height })
    sections.push({
      key,
      el,
      tag: el.tagName.toLowerCase(),
      y: Math.round(r.top + sy),
      height: Math.round(r.height),
      fixed,
      header,
      footer: el.tagName === 'FOOTER',
      backdrop,
    })
  }
  const sectionOf = (node) => sections.find((s) => s.el.contains(node))?.key ?? 'page'

  const opacityOf = (el) => {
    let o = 1
    for (let e = el; e && e !== document.documentElement; e = e.parentElement)
      o *= Number(cs(e).opacity)
    return o
  }
  const hidden = (el) => {
    const st = cs(el)
    if (st.visibility === 'hidden' || st.display === 'none') return true
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const s = cs(e)
      if (s.clipPath === 'inset(50%)' || (s.position === 'absolute' && s.width === '1px' && s.height === '1px'))
        return true
    }
    return false
  }
  const shadowOf = (v) => {
    if (!v || v === 'none') return undefined
    const m = /(rgba?\([^)]*\)|#[0-9a-fA-F]{3,8})\s+(-?[\d.]+)px\s+(-?[\d.]+)px(?:\s+([\d.]+)px)?(?:\s+(-?[\d.]+)px)?/.exec(v)
    if (!m) return undefined
    const blur = Number(m[4] ?? 0)
    const spread = Number(m[5] ?? 0)
    let color = m[1]
    // shapes take no spread: a shadow pulled in under its box shows as a fainter one
    if (spread < 0 && blur > 0) {
      const k = Math.max(0.15, 1 + spread / blur)
      color = color.replace(/rgba\(([^,]+),([^,]+),([^,]+),\s*([\d.]+)\)/, (_, r, g, b, a) => `rgba(${r},${g},${b}, ${Math.round(Number(a) * k * 100) / 100})`)
    }
    return { color, x: Number(m[2]), y: Number(m[3]), blur }
  }
  const pageRect = (r) => ({ x: r.left + sx, y: r.top + sy, width: r.width, height: r.height })

  const records = []
  const runStyle = (el) => {
    const st = cs(el)
    const deco = st.textDecorationLine
    return {
      family: st.fontFamily,
      size: parseFloat(st.fontSize),
      weight: Number(st.fontWeight),
      italic: st.fontStyle !== 'normal',
      color: st.color,
      letterSpacing: st.letterSpacing === 'normal' ? 0 : parseFloat(st.letterSpacing),
      transform: st.textTransform,
      underline: deco.includes('underline'),
      strike: deco.includes('line-through'),
      stretch: st.fontStretch,
      variation: st.fontVariationSettings,
      opticalSizing: st.fontOpticalSizing,
      lineHeight: st.lineHeight,
      shadow: shadowOf(st.textShadow),
      whiteSpace: st.whiteSpace,
    }
  }

  const blockOf = (node) => {
    let b = node.parentElement
    while (b && ['inline', 'contents'].includes(cs(b).display) && b !== document.body)
      b = b.parentElement
    return b
  }

  function textBlock(block) {
    // the block's own text: text nodes whose nearest block is this one, and line breaks
    const runs = []
    const nodes = []
    const walk = (n) => {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) {
          if (blockOf(c) === block) {
            const el = c.parentElement
            const st = cs(el)
            const fs = parseFloat(st.fontSize)
            // an inline box spaced by its margin or padding reads as a space between words
            const gap = (side) =>
              el !== block && parseFloat(st[`margin${side}`]) + parseFloat(st[`padding${side}`]) >= fs * 0.2
            runs.push({ text: c.textContent, el, node: c, gapBefore: gap('Left'), gapAfter: gap('Right') })
            nodes.push(c)
          }
        } else if (c.nodeType === 1) {
          if (c.tagName === 'BR') runs.push({ text: '\n', el: c.parentElement, br: true })
          else if (['inline', 'contents'].includes(cs(c).display) && !c.closest('svg')) walk(c)
        }
      }
    }
    walk(block)
    if (!nodes.some((n) => n.textContent.trim())) return
    if (hidden(block) || nodes.every((n) => hidden(n.parentElement))) return
    const range = document.createRange()
    range.setStartBefore(nodes[0])
    range.setEndAfter(nodes[nodes.length - 1])
    const rects = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5)
    if (!rects.length) return
    const box = {
      left: Math.min(...rects.map((r) => r.left)),
      top: Math.min(...rects.map((r) => r.top)),
      right: Math.max(...rects.map((r) => r.right)),
      bottom: Math.max(...rects.map((r) => r.bottom)),
    }
    // lines: a rect whose middle falls inside a line found so far belongs to it (a small
    // superscript-like unit beside a big figure is on the figure's line)
    const tops = []
    for (const r of rects) {
      const mid = (r.top + r.bottom) / 2
      const line = tops.find((l) => l.top <= mid && mid <= l.bottom)
      if (line) {
        line.top = Math.min(line.top, r.top)
        line.bottom = Math.max(line.bottom, r.bottom)
      } else tops.push({ top: r.top, bottom: r.bottom })
    }
    const bst = cs(block)
    const br = block.getBoundingClientRect()
    const content = {
      left: br.left + parseFloat(bst.paddingLeft) + parseFloat(bst.borderLeftWidth),
      right: br.right - parseFloat(bst.paddingRight) - parseFloat(bst.borderRightWidth),
    }
    const opacity = opacityOf(block)
    if (opacity < 0.02) return
    // the base style is the style of the longest run (a list item's link, not the item)
    const longest = runs.reduce((m, r) => (r.text.trim().length > m.text.trim().length ? r : m), runs[0])
    records.push({
      kind: 'text',
      section: sectionOf(block),
      tag: block.tagName.toLowerCase(),
      cls: typeof block.className === 'string' ? block.className : '',
      box: { x: box.left + sx, y: box.top + sy, width: box.right - box.left, height: box.bottom - box.top },
      content: { x: content.left + sx, width: content.right - content.left },
      lines: tops.length,
      align: bst.textAlign,
      opacity,
      base: { ...runStyle(longest.el), lineHeight: runStyle(block).lineHeight },
      runs: runs.map((r, i) => {
        let text = r.text
        if (r.gapBefore && i && !/\s$/.test(runs[i - 1].text) && !/^\s/.test(text)) text = ` ${text}`
        if (r.gapAfter && i < runs.length - 1 && !/^\s/.test(runs[i + 1].text) && !/\s$/.test(text)) text = `${text} `
        let rect
        if (r.node) {
          // the glyphs only: a run's own spaces at its ends would move it off its place
          const rr = document.createRange()
          const t = r.node.textContent
          const lead = t.length - t.trimStart().length
          const trail = t.length - t.trimEnd().length
          if (lead < t.length) {
            rr.setStart(r.node, lead)
            rr.setEnd(r.node, t.length - trail)
          } else rr.selectNodeContents(r.node)
          const rs = [...rr.getClientRects()].filter((q) => q.width > 0.5)
          if (rs.length)
            rect = {
              x: Math.min(...rs.map((q) => q.left)) + sx,
              y: Math.min(...rs.map((q) => q.top)) + sy,
              right: Math.max(...rs.map((q) => q.right)) + sx,
              bottom: Math.max(...rs.map((q) => q.bottom)) + sy,
            }
        }
        return { text, br: !!r.br, style: runStyle(r.el), rect }
      }),
      link: longest.el.closest('a')?.getAttribute('href') ?? undefined,
    })
  }

  function boxOf(el) {
    const st = cs(el)
    const sides = ['Top', 'Right', 'Bottom', 'Left'].map((s) => ({
      side: s.toLowerCase(),
      width: parseFloat(st[`border${s}Width`]),
      style: st[`border${s}Style`],
      color: st[`border${s}Color`],
    }))
    const borders = sides.filter(
      (b) => b.width > 0 && b.style !== 'none' && !/rgba\([^)]*,\s*0\)$/.test(b.color),
    )
    const bg = st.backgroundColor
    const hasBg = bg && bg !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(bg)
    // a gradient sized to nothing (an underline that grows on hover) draws nothing; its box
    // is still recorded, empty, so the ids after it stay those of earlier extracts
    const sized = !/^0(px|%)?(\s|,|$)/.test(st.backgroundSize)
    const image = st.backgroundImage !== 'none' && sized ? st.backgroundImage : undefined
    const shadow = st.boxShadow !== 'none' ? shadowOf(st.boxShadow) : undefined
    const empty = !hasBg && !image && !borders.length && !shadow
    if (empty && (st.backgroundImage === 'none' || sized)) return
    const r = el.getBoundingClientRect()
    if (r.width < 0.5 || r.height < 0.5 || hidden(el)) return
    const opacity = opacityOf(el)
    if (opacity < 0.02) return
    if (image) report.backgrounds.push({ section: sectionOf(el), cls: String(el.className), image: image.slice(0, 160) })
    records.push({
      kind: 'box',
      section: sectionOf(el),
      tag: el.tagName.toLowerCase(),
      cls: typeof el.className === 'string' ? el.className : '',
      rect: pageRect(r),
      fill: hasBg ? bg : undefined,
      image,
      borders,
      radius: st.borderTopLeftRadius,
      shadow,
      transform: st.transform !== 'none' ? st.transform : undefined,
      opacity,
      pseudo: el.dataset.gxPseudo,
      empty,
    })
  }

  // ---- SVG
  const SKIP = new Set(['defs', 'clippath', 'pattern', 'mask', 'symbol', 'marker', 'lineargradient', 'radialgradient', 'filter', 'title', 'desc', 'style', 'script'])
  const GEOMETRY = new Set(['path', 'line', 'polyline', 'polygon', 'rect', 'circle', 'ellipse'])
  const ctmOf = (el) => {
    const m = el.getScreenCTM()
    return [m.a, m.b, m.c, m.d, m.e + sx, m.f + sy]
  }
  const paintOf = (el, which) => {
    const st = cs(el)
    const v = st[which]
    const alpha = Number(st[`${which}Opacity`])
    if (!v || v === 'none') return undefined
    const m = /url\("?#([^")]+)"?\)/.exec(v)
    if (!m) return { color: v, alpha }
    const g = document.getElementById(m[1])
    if (!g) return undefined
    const tag = g.tagName.toLowerCase()
    if (tag === 'pattern') {
      report.patterns.push(m[1])
      return undefined
    }
    if (tag !== 'lineargradient' && tag !== 'radialgradient') return undefined
    let src = g
    while (!src.querySelector('stop') && src.getAttribute('href')) src = document.getElementById(src.getAttribute('href').slice(1))
    const stops = [...src.querySelectorAll('stop')].map((s) => {
      const ss = cs(s)
      return { offset: Number(s.getAttribute('offset') ?? 0), color: ss.stopColor, alpha: Number(ss.stopOpacity) }
    })
    const num = (k, d) => parseFloat(g.getAttribute(k) ?? d)
    const angle = tag === 'lineargradient'
      ? 90 + (Math.atan2(num('y2', 0) - num('y1', 0), num('x2', 1) - num('x1', 0)) * 180) / Math.PI
      : 0
    return { gradient: { type: tag === 'lineargradient' ? 'linear' : 'radial', angle, stops }, alpha }
  }
  const pathOf = (el) => {
    const n = (k) => parseFloat(el.getAttribute(k) ?? 0)
    switch (el.tagName.toLowerCase()) {
      case 'path':
        return el.getAttribute('d')
      case 'line':
        return `M${n('x1')} ${n('y1')} L${n('x2')} ${n('y2')}`
      case 'polyline':
      case 'polygon': {
        const p = (el.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number)
        let d = ''
        for (let i = 0; i + 1 < p.length; i += 2) d += `${i ? 'L' : 'M'}${p[i]} ${p[i + 1]} `
        return el.tagName.toLowerCase() === 'polygon' ? `${d}Z` : d
      }
      case 'rect': {
        const [x, y, w, h] = [n('x'), n('y'), n('width'), n('height')]
        return `M${x} ${y} H${x + w} V${y + h} H${x} Z`
      }
      case 'circle':
      case 'ellipse': {
        const cx = n('cx')
        const cy = n('cy')
        const rx = el.tagName.toLowerCase() === 'circle' ? n('r') : n('rx')
        const ry = el.tagName.toLowerCase() === 'circle' ? n('r') : n('ry')
        return `M${cx - rx} ${cy} A${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A${rx} ${ry} 0 1 0 ${cx - rx} ${cy} Z`
      }
    }
  }
  const clipOf = (el, svg) => {
    for (let e = el; e && e !== svg.parentElement; e = e.parentElement) {
      const v = e.getAttribute('clip-path')
      if (!v) continue
      const m = /url\(#([^)]+)\)/.exec(v)
      const c = m && document.getElementById(m[1])
      if (!c) return { id: m?.[1], shapes: [] }
      const shapes = [...c.children].filter((k) => GEOMETRY.has(k.tagName.toLowerCase()))
      return { id: m[1], d: shapes.map(pathOf), ctm: ctmOf(e) }
    }
  }
  let svgIndex = 0
  const svgs = []
  function svgOf(svg) {
    const r = svg.getBoundingClientRect()
    if (r.width < 2 || r.height < 2 || hidden(svg)) return
    const index = svgIndex++
    const section = sectionOf(svg)
    // where the drawing sits, for pictures snapshotted from it (gallery.mjs snapshot)
    svgs.push({ index, section, ...pageRect(r) })
    const walk = (el) => {
      for (const c of el.children) {
        const tag = c.tagName.toLowerCase()
        if (SKIP.has(tag)) continue
        if (cs(c).display === 'none') continue
        if (tag === 'text') {
          const st = cs(c)
          if (opacityOf(c) < 0.02) continue
          const ctm = ctmOf(c)
          const scale = Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]))
          const bb = c.getBBox()
          const cxu = bb.x + bb.width / 2
          const cyu = bb.y + bb.height / 2
          const [ma, mb, mc, md, me, mf] = ctm
          records.push({
            kind: 'svgtext',
            section,
            svg: index,
            text: c.textContent.replace(/\s+/g, ' ').trim(),
            cls: c.getAttribute('class') ?? '',
            data: { ...c.dataset, ...c.parentElement.dataset },
            center: { x: ma * cxu + mc * cyu + me, y: mb * cxu + md * cyu + mf },
            width: bb.width * scale,
            height: bb.height * scale,
            rotation: (Math.atan2(mb, ma) * 180) / Math.PI,
            anchor: st.textAnchor,
            size: parseFloat(st.fontSize) * scale,
            family: st.fontFamily,
            weight: Number(st.fontWeight),
            letterSpacing: st.letterSpacing === 'normal' ? 0 : parseFloat(st.letterSpacing) * scale,
            fill: paintOf(c, 'fill'),
            opacity: opacityOf(c),
          })
        } else if (GEOMETRY.has(tag)) {
          const st = cs(c)
          if (opacityOf(c) < 0.02) continue
          if (st.filter && st.filter !== 'none') report.filters.push(`${section}: ${tag}.${c.getAttribute('class') ?? ''} ${st.filter}`)
          records.push({
            kind: 'svg',
            section,
            svg: index,
            tag,
            cls: c.getAttribute('class') ?? '',
            data: { ...c.parentElement.dataset, ...c.dataset },
            d: pathOf(c),
            ctm: ctmOf(c),
            fill: tag === 'line' ? undefined : paintOf(c, 'fill'),
            stroke: paintOf(c, 'stroke'),
            strokeWidth: parseFloat(st.strokeWidth),
            // a dash as long as the path is a drawing-on, finished: the stroke is solid
            dash:
              st.strokeDasharray !== 'none' &&
              !(parseFloat(st.strokeDasharray) >= (c.getTotalLength?.() ?? Infinity) * 0.98),
            cap: st.strokeLinecap,
            join: st.strokeLinejoin,
            opacity: opacityOf(c),
            clip: clipOf(c, svg),
          })
        } else walk(c)
      }
    }
    walk(svg)
  }

  function visit(el) {
    if (el.nodeType !== 1) return
    const tag = el.tagName.toLowerCase()
    if (['script', 'style', 'noscript', 'template', 'link', 'meta'].includes(tag)) return
    if (cs(el).display === 'none') return
    if (tag === 'svg') return svgOf(el)
    if (tag === 'canvas') {
      const r = el.getBoundingClientRect()
      report.canvases.push({ section: sectionOf(el), id: el.id, ...pageRect(r) })
      return
    }
    if (tag === 'img' || tag === 'video') {
      const r = el.getBoundingClientRect()
      report.images.push({ section: sectionOf(el), src: el.getAttribute('src'), ...pageRect(r) })
      return
    }
    if (el !== document.body && el !== main) boxOf(el)
    for (const c of el.children) visit(c)
    const d = cs(el).display
    if (!['inline', 'contents'].includes(d)) textBlock(el)
  }
  visit(document.body)

  return {
    width: document.documentElement.clientWidth,
    height: document.documentElement.scrollHeight,
    background: cs(document.body).backgroundColor,
    bodyImage: cs(document.body).backgroundImage.slice(0, 200),
    sections: sections.map(({ el: _el, ...s }) => s),
    records,
    svgs,
    report,
  }
}

function snapshotSvg({ selector, remove }) {
  const host = document.querySelector(selector)
  if (!host) throw new Error(`no element matches ${selector}`)
  const svg = host.tagName.toLowerCase() === 'svg' ? host : host.querySelector('svg')
  const r = svg.getBoundingClientRect()
  const clone = svg.cloneNode(true)
  const live = [svg, ...svg.querySelectorAll('*')]
  const copy = [clone, ...clone.querySelectorAll('*')]
  const PROPS = ['fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'filter', 'clip-path', 'mask', 'display', 'visibility', 'transform', 'transform-origin', 'transform-box']
  live.forEach((el, i) => {
    const st = getComputedStyle(el)
    copy[i].setAttribute('style', PROPS.map((p) => `${p}:${st.getPropertyValue(p)}`).join(';'))
    copy[i].removeAttribute('class')
  })
  const drop = new Set(remove.flatMap((sel) => [...svg.querySelectorAll(sel)]))
  live.forEach((el, i) => {
    if (drop.has(el)) copy[i].remove()
  })
  for (const t of clone.querySelectorAll('text')) t.remove()
  // bring along every gradient, pattern, filter and clip path the clone refers to
  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs')
  const have = new Set([...clone.querySelectorAll('[id]')].map((e) => e.id))
  const queue = [clone]
  while (queue.length) {
    const node = queue.shift()
    const refs = new Set()
    for (const e of [node, ...node.querySelectorAll('*')]) {
      for (const at of e.attributes) {
        for (const m of at.value.matchAll(/url\("?#([^")]+)"?\)/g)) refs.add(m[1])
        if ((at.name === 'href' || at.name === 'xlink:href') && at.value.startsWith('#')) refs.add(at.value.slice(1))
      }
    }
    for (const id of refs) {
      if (have.has(id)) continue
      const src = document.getElementById(id)
      if (!src) continue
      const c = src.cloneNode(true)
      defs.append(c)
      have.add(id)
      queue.push(c)
    }
  }
  clone.prepend(defs)
  clone.setAttribute('width', String(Math.round(r.width)))
  clone.setAttribute('height', String(Math.round(r.height)))
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clone.removeAttribute('aria-hidden')
  return { svg: clone.outerHTML, width: Math.round(r.width), height: Math.round(r.height) }
}
/* eslint-enable no-undef */

// ---------------------------------------------------------------- extraction (node)

const HOSTED = JSON.parse(
  readFileSync(join(REPO, 'packages', 'fonts', 'hosted', 'manifest.json'), 'utf8'),
).families
const FONT_MAP = JSON.parse(readFileSync(join(here, 'fonts.json'), 'utf8'))

/** the hosted family for a CSS font-family list, and whether it is the site's own */
function hostedFamily(list) {
  const families = list.split(',').map((f) => f.trim().replace(/^["']|["']$/g, ''))
  const first = families[0]
  if (HOSTED[first]) return { family: first, exact: true }
  if (FONT_MAP.families[first]) return { family: FONT_MAP.families[first], exact: false, was: first }
  const generic = families.find((f) => FONT_MAP.generic[f])
  return { family: FONT_MAP.generic[generic ?? 'sans-serif'], exact: false, was: first }
}

const r2 = (n) => Math.round(n * 100) / 100
const r1 = (n) => Math.round(n * 10) / 10

/** oklab(), oklch() and color(srgb …) (what color-mix() computes to) → rgba() */
function srgbOf(css) {
  const m = /^(oklab|oklch|color)\(([^)]+)\)$/.exec(css ?? '')
  if (!m) return css
  const parts = m[2].replace(/^srgb\s+/, '').split(/[\s/]+/).filter(Boolean).map(parseFloat)
  const [p0, p1, p2, a = 1] = parts
  let rgb
  if (m[1] === 'color') rgb = [p0, p1, p2]
  else {
    const [L, A, B] = m[1] === 'oklch' ? [p0, p1 * Math.cos((p2 * Math.PI) / 180), p1 * Math.sin((p2 * Math.PI) / 180)] : [p0, p1, p2]
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3
    const mm = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3
    const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3
    const lin = [
      4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s,
    ]
    rgb = lin.map((x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.max(0, x) ** (1 / 2.4) - 0.055))
  }
  const [r, g, b] = rgb.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255))
  return `rgba(${r}, ${g}, ${b}, ${a})`
}

/** the weight ranges of a hosted family's variable faces (its faces.json) */
const rangesOf = (family) => {
  const slug = HOSTED[family]?.slug
  try {
    const faces = JSON.parse(readFileSync(join(REPO, 'packages', 'fonts', 'hosted', slug, 'faces.json'), 'utf8')).faces
    return faces.map((f) => f.weight).filter((w) => Array.isArray(w) && w[0] < w[1])
  } catch {
    return []
  }
}

/**
 * The site's weight when the hosted family ships it or a variable face covers it (the
 * audit's rule, AUTHORING.md, Fonts); otherwise its nearest shipped weight, in the report.
 */
function hostedWeight(family, weight, id, notes) {
  const shipped = HOSTED[family]?.weights ?? [400]
  if (shipped.includes(weight) || rangesOf(family).some(([lo, hi]) => lo <= weight && weight <= hi))
    return weight
  const pick = shipped.reduce((a, b) => (Math.abs(b - weight) < Math.abs(a - weight) ? b : a))
  notes.weights.add(`${id}: ${family} ${weight} → ${pick}`)
  return pick
}

/** fontStretch (%) for a computed font-stretch, when the hosted family has a width axis */
function hostedStretch(family, stretch, id, notes) {
  const pct = parseFloat(stretch)
  if (!pct || pct === 100) return undefined
  const range = HOSTED[family]?.axes?.wdth
  if (!range) {
    notes.stretch.add(`${id}: ${family} has no width axis (site: ${stretch})`)
    return undefined
  }
  const v = Math.min(range[1], Math.max(range[0], pct))
  if (v !== pct) notes.stretch.add(`${id}: ${stretch} clamped to ${v} % (hosted ${range.join('–')})`)
  return v
}

/** CSS colour → #rrggbb or rgba() (templates take no other forms) */
function colour(css, alpha = 1) {
  css = srgbOf(css)
  const m = /rgba?\(([^)]+)\)/.exec(css ?? '')
  if (!m) return css
  const [r, g, b, a0 = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number)
  const al = Math.round(a0 * alpha * 1000) / 1000
  if (al >= 0.999) return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
  return `rgba(${r}, ${g}, ${b}, ${al})`
}

const gradientOf = (g, alpha = 1) => ({
  type: g.type,
  angle: Math.round(g.angle),
  stops: g.stops.map((s) => ({ color: colour(s.color, s.alpha * alpha), offset: s.offset })),
})

/** a run style that a template run may not carry (only the family and the weight) */
const otherStyle = (s, b) =>
  colour(s.color) !== colour(b.color) ||
  r1(s.size) !== r1(b.size) ||
  r2(s.letterSpacing / s.size) !== r2(b.letterSpacing / b.size) ||
  s.italic !== b.italic ||
  s.transform !== b.transform ||
  s.underline !== b.underline

/**
 * One text block → text elements. Template runs set only the family and the weight (a
 * translation replaces the whole text): a one-line block whose runs differ in colour,
 * size or tracking becomes one element per run, placed where the site has it; a longer
 * block keeps only the families and weights of its runs.
 */
function textElements(rec, id, notes) {
  const runs = rec.runs.filter((r) => !r.br && r.text.trim())
  const split = rec.lines === 1 && !rec.runs.some((r) => r.br) && runs.some((r) => otherStyle(r.style, rec.base))
  if (!split) return [textElement(rec, id, notes)]
  const groups = []
  for (const r of rec.runs) {
    const prev = groups.at(-1)
    if (prev && !otherStyle(r.style, prev.style)) prev.runs.push(r)
    else groups.push({ style: r.style, runs: [r] })
  }
  // until fontStretch lands the text sets at normal width: a later part moves left by as
  // much as the stretched parts before it shrink (README, The plan file; spec, Fonts)
  const canStretch = !!HOSTED[hostedFamily(rec.base.family).family]?.axes?.wdth
  const shrink = canStretch ? 1 : 100 / (parseFloat(rec.base.stretch) || 100)
  const x0 = rec.box.x
  return groups
    .filter((g) => g.runs.some((r) => r.text.trim() && r.rect))
    .map((g, i) => {
      const rects = g.runs.filter((r) => r.rect && r.text.trim()).map((r) => r.rect)
      const box = {
        x: Math.min(...rects.map((q) => q.x)),
        y: Math.min(...rects.map((q) => q.y)),
        width: Math.max(...rects.map((q) => q.right)) - Math.min(...rects.map((q) => q.x)),
        height: Math.max(...rects.map((q) => q.bottom)) - Math.min(...rects.map((q) => q.y)),
      }
      box.x = x0 + (box.x - x0) * shrink
      const part = { ...rec, runs: g.runs, base: { ...g.style, lineHeight: rec.base.lineHeight }, box, align: 'left', content: { x: box.x, width: box.width } }
      return textElement(part, i ? `${id}-r${i + 1}` : id, notes)
    })
}

function textElement(rec, id, notes) {
  const font = hostedFamily(rec.base.family)
  if (!font.exact) notes.fonts.add(`${font.was} → ${font.family}`)
  const pre = /pre/.test(rec.base.whiteSpace)
  // the text: runs joined, white space collapsed as the browser did
  let parts = rec.runs.map((r) => ({ ...r, text: r.br ? '\n' : pre ? r.text : r.text.replace(/\s+/g, ' ') }))
  // trim the ends and around line breaks
  const joined = parts.map((p) => p.text).join('')
  const lead = joined.length - joined.trimStart().length
  if (lead) parts[0] = { ...parts[0], text: parts[0].text.slice(lead) }
  const last = parts.length - 1
  parts[last] = { ...parts[last], text: parts[last].text.trimEnd() }
  parts = parts.map((p, i) => ({
    ...p,
    text: p.text.replace(/ ?\n ?/g, '\n').replace(/^ /, i && parts[i - 1].text.endsWith('\n') ? '' : ' ').replace(/^ /, i ? ' ' : ''),
  }))
  const text = parts.map((p) => p.text).join('').replace(/ +\n/g, '\n').replace(/\n +/g, '\n')
  const b = rec.base
  const fontSize = r1(b.size)
  const lineHeight = b.lineHeight === 'normal' ? 1.2 : r2(parseFloat(b.lineHeight) / b.size)
  const align = { start: 'left', left: 'left', center: 'center', right: 'right', end: 'right', justify: 'justify', '-webkit-center': 'center' }[rec.align] ?? 'left'
  const multi = rec.lines > 1 || text.includes('\n')
  let x = rec.box.x
  let width = rec.box.width
  if (multi) {
    x = rec.content.x
    width = rec.content.width
  } else {
    // one line: its own width with room for a different font's metrics
    const slack = width * 0.12 + 8
    width += slack
    if (align === 'center') x -= slack / 2
    else if (align === 'right') x -= slack
  }
  const el = {
    id,
    type: 'text',
    x: r1(x),
    // the renderer's box is the line boxes: the glyph rects sit centred in them
    y: r1(rec.box.y - (lineHeight * fontSize - rec.box.height / Math.max(1, rec.lines)) / 2),
    width: r1(width),
    height: r1(Math.max(1, rec.lines) * lineHeight * fontSize),
    rotation: 0,
    opacity: r2(rec.opacity),
    text,
    fontFamily: font.family,
    fontSize,
    fontWeight: hostedWeight(font.family, b.weight, id, notes),
    italic: b.italic,
    underline: b.underline,
    strike: b.strike,
    align,
    lineHeight,
    letterSpacing: r2(b.letterSpacing / b.size),
    color: colour(b.color),
    autoHeight: true,
  }
  const stretch = hostedStretch(font.family, b.stretch, id, notes)
  if (stretch !== undefined) el.fontStretch = stretch
  // the other axes where the family is hosted with them (docs/spec/fonts.md): the browser
  // sizes `opsz` automatically unless the site turns it off
  const axes = HOSTED[font.family]?.axes ?? {}
  const within = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v))
  const variation = {}
  for (const [, tag, v] of String(b.variation ?? '').matchAll(/["'](\w{4})["']\s+(-?[\d.]+)/g))
    if (axes[tag] && tag !== 'wdth' && tag !== 'wght') variation[tag] = within(Number(v), axes[tag])
  if (axes.opsz && variation.opsz === undefined && b.opticalSizing !== 'none')
    variation.opsz = within(Math.round(fontSize), axes.opsz)
  if (Object.keys(variation).length) el.fontVariation = variation
  if (b.transform && b.transform !== 'none') el.textTransform = b.transform
  if (b.shadow) el.shadow = { x: b.shadow.x, y: b.shadow.y, blur: b.shadow.blur, color: colour(b.shadow.color) }
  if (rec.base.whiteSpace === 'nowrap' && !multi) el.wrap = false
  // runs that differ from the base become rich runs
  const key = (s) => [hostedFamily(s.family).family, s.weight, s.stretch].join('|')
  if (parts.some((p) => !p.br && p.text.trim() && key(p.style) !== key(b))) {
    if (parts.some((p) => !p.br && p.text.trim() && otherStyle(p.style, b)))
      notes.runs.add(`${id}: runs differing in colour, size or tracking kept the base style`)
    const paragraphs = [{ runs: [] }]
    for (const p of parts) {
      const lines = p.text.split('\n')
      lines.forEach((line, i) => {
        if (i) paragraphs.push({ runs: [] })
        if (!line) return
        const run = { text: line }
        const s = p.style
        const f = hostedFamily(s.family)
        if (f.family !== el.fontFamily) run.fontFamily = f.family
        const w = hostedWeight(f.family, s.weight, id, notes)
        if (w !== el.fontWeight) run.fontWeight = w
        const fs = hostedStretch(f.family, s.stretch, id, notes)
        if (fs !== el.fontStretch && (fs ?? 100) !== (el.fontStretch ?? 100)) run.fontStretch = fs ?? 100
        paragraphs.at(-1).runs.push(run)
      })
    }
    for (const p of paragraphs) if (!p.runs.length) p.runs.push({ text: '' })
    el.paragraphs = paragraphs
    el.text = paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n')
  }
  return el
}

/** split on commas outside parentheses */
function splitTop(s) {
  const out = []
  let depth = 0
  let cur = ''
  for (const ch of s) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && !depth) {
      out.push(cur.trim())
      cur = ''
    } else cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

/**
 * A CSS background-image with one plain linear or radial gradient → a template gradient
 * fill; anything else (several layers, repeating gradients, url()) → undefined.
 */
function cssGradient(image) {
  const m = /^(linear|radial)-gradient\((.*)\)$/.exec(image ?? '')
  if (!m) return undefined
  const parts = splitTop(m[2])
  let angle = 180
  if (m[1] === 'linear') {
    const a = /^(-?[\d.]+)deg$/.exec(parts[0])
    const to = /^to (top|right|bottom|left)$/.exec(parts[0])
    if (a) angle = Number(a[1])
    else if (to) angle = { top: 0, right: 90, bottom: 180, left: 270 }[to[1]]
    if (a || to) parts.shift()
  } else if (!/^(rgb|#)/.test(parts[0])) parts.shift() // shape and position: ignored
  const stops = parts.map((p) => {
    const c = /^(rgba?\([^)]*\)|#[0-9a-fA-F]{3,8})\s*([\d.]+%)?/.exec(p)
    return c ? { color: colour(c[1]), offset: c[2] ? parseFloat(c[2]) / 100 : undefined } : null
  })
  if (stops.length < 2 || stops.some((x) => !x)) return undefined
  stops.forEach((s, i) => {
    if (s.offset === undefined) s.offset = i / (stops.length - 1)
  })
  return { type: m[1], angle: m[1] === 'linear' ? angle : 0, stops }
}

function boxElements(rec, id) {
  const out = []
  const { rect } = rec
  const fill = rec.fill ? colour(rec.fill) : cssGradient(rec.image)
  const border = rec.borders
  const all4 =
    border.length === 4 && border.every((b) => b.width === border[0].width && b.color === border[0].color)
  if (fill || all4) {
    const radius = parseFloat(rec.radius) || 0
    const round = radius >= Math.min(rect.width, rect.height) / 2 - 0.5
    const el = {
      id,
      type: 'shape',
      shapeId: radius ? (round ? (Math.abs(rect.width - rect.height) < 1 ? 'circle' : 'pill') : 'rounded-rect') : 'rect',
      x: r1(rect.x),
      y: r1(rect.y),
      width: r1(rect.width),
      height: r1(rect.height),
      rotation: 0,
      opacity: r2(rec.opacity),
      fill: fill ?? 'transparent',
      strokeWidth: all4 ? border[0].width : 0,
    }
    if (all4) el.stroke = colour(border[0].color)
    // the corner's radius (a rounded rectangle's own default is a sixth of its short side)
    if (el.shapeId === 'rounded-rect')
      el.adjust = { adj: Math.round((radius / Math.min(rect.width, rect.height)) * 100000) }
    if (rec.shadow) el.shadow = { ...rec.shadow, color: colour(rec.shadow.color) }
    out.push(el)
  }
  if (!all4)
    border.forEach((b, i) => {
      const horizontal = b.side === 'top' || b.side === 'bottom'
      const len = horizontal ? rect.width : rect.height
      const cx = b.side === 'left' ? rect.x + b.width / 2 : b.side === 'right' ? rect.x + rect.width - b.width / 2 : rect.x + rect.width / 2
      const cy = b.side === 'top' ? rect.y + b.width / 2 : b.side === 'bottom' ? rect.y + rect.height - b.width / 2 : rect.y + rect.height / 2
      out.push({
        id: `${id}-${b.side}`,
        type: 'line',
        x: r1(cx - len / 2),
        y: r1(cy - 1),
        width: r1(len),
        height: 2,
        rotation: horizontal ? 0 : 90,
        opacity: r2(rec.opacity),
        stroke: colour(b.color),
        strokeWidth: b.width,
        strokeStyle: b.style === 'dashed' ? 'dashed' : b.style === 'dotted' ? 'dotted' : 'solid',
        startCap: 'none',
        endCap: 'none',
      })
      void i
    })
  return out
}

/** one SVG geometry record → a shape in page pixels, clipped when the clip is convex */
function svgSegments(rec, notes) {
  let segs = transformSegments(parsePath(rec.d), rec.ctm)
  if (rec.clip) {
    const clip = rec.clip.d?.length === 1 ? transformSegments(parsePath(rec.clip.d[0]), rec.clip.ctm) : null
    const poly = clip && polylines(clip)
    const lines = polylines(segs)
    if (poly?.length === 1 && isConvex(poly[0].slice(0, -1)) && lines) {
      const pieces = clipToConvex(lines.flatMap((l) => l.slice(1).map((p, i) => [l[i], p])), poly[0].slice(0, -1))
      segs = pieces.flatMap(([p, q]) => [['M', ...p], ['L', ...q]])
    } else notes.clip.add(`${rec.section}: ${rec.tag}.${rec.cls} clip #${rec.clip.id} kept unclipped`)
  }
  return segs
}

function svgStyleKey(rec) {
  return JSON.stringify([rec.svg, rec.fill, rec.stroke, rec.strokeWidth, rec.dash, rec.cap, rec.join, r2(rec.opacity), rec.data, rec.clip?.id])
}

function svgShape(rec, segs, id) {
  if (!segs.length) return
  const shape = segmentsToShape(segs)
  const scale = matrixScale(rec.ctm)
  const fill = rec.fill
  const stroke = rec.stroke
  if (!fill && !stroke) return
  const el = {
    id,
    type: 'shape',
    shapeId: 'rect',
    path: shape.path,
    x: shape.x,
    y: shape.y,
    width: shape.width,
    height: shape.height,
    rotation: 0,
    opacity: r2(rec.opacity),
    fill: fill ? (fill.gradient ? gradientOf(fill.gradient, fill.alpha) : colour(fill.color, fill.alpha)) : 'transparent',
    strokeWidth: stroke ? r2(rec.strokeWidth * scale) : 0,
  }
  if (stroke) {
    el.stroke = stroke.gradient
      ? colour(stroke.gradient.stops[0].color, stroke.gradient.stops[0].alpha * stroke.alpha)
      : colour(stroke.color, stroke.alpha)
    if (stroke.gradient) el.strokeGradient = gradientOf(stroke.gradient, stroke.alpha)
    el.strokeStyle = rec.dash ? 'dashed' : 'solid'
    el.strokeCap = { butt: 'flat', round: 'round', square: 'square' }[rec.cap] ?? 'flat'
    el.strokeJoin = { round: 'round', bevel: 'bevel', miter: 'miter' }[rec.join] ?? 'miter'
  }
  return el
}

function svgText(rec, id, notes) {
  const font = hostedFamily(rec.family)
  if (!font.exact) notes.fonts.add(`${font.was} → ${font.family}`)
  const w = rec.width * 1.12 + 6
  const h = rec.height
  const align = rec.anchor === 'middle' ? 'center' : rec.anchor === 'end' ? 'right' : 'left'
  // keep the anchor point where the site has it
  const shift = align === 'left' ? (w - rec.width) / 2 : align === 'right' ? -(w - rec.width) / 2 : 0
  const rad = (rec.rotation * Math.PI) / 180
  return {
    id,
    type: 'text',
    x: r1(rec.center.x + shift * Math.cos(rad) - w / 2),
    y: r1(rec.center.y + shift * Math.sin(rad) - h / 2),
    width: r1(w),
    height: r1(h),
    rotation: r2(rec.rotation),
    opacity: r2(rec.opacity),
    text: rec.text,
    fontFamily: font.family,
    fontSize: r1(rec.size),
    fontWeight: hostedWeight(font.family, rec.weight, id, notes),
    italic: false,
    underline: false,
    strike: false,
    align,
    lineHeight: 1.2,
    letterSpacing: r2(rec.letterSpacing / rec.size),
    color: rec.fill ? colour(rec.fill.color, rec.fill.alpha) : '#000000',
    autoHeight: true,
    wrap: false,
  }
}

/**
 * Table and list borders come one cell at a time: horizontal rules of one style that meet
 * on one line become one line (it keeps the first one's place in the stacking order).
 */
function mergeRules(elements) {
  const key = (el) => [el.stroke, el.strokeWidth, el.strokeStyle, el.opacity, Math.round(el.y * 2)].join('|')
  const lines = elements.filter((e) => e.el.type === 'line' && e.el.rotation === 0)
  const bySection = new Map()
  for (const e of lines) {
    const k = `${e.section}|${key(e.el)}`
    if (!bySection.has(k)) bySection.set(k, [])
    bySection.get(k).push(e)
  }
  const gone = new Set()
  for (const group of bySection.values()) {
    group.sort((p, q) => p.el.x - q.el.x)
    let cur = group[0]
    for (const e of group.slice(1)) {
      const end = cur.el.x + cur.el.width
      if (e.el.x <= end + 2) {
        cur.el.width = r1(Math.max(end, e.el.x + e.el.width) - cur.el.x)
        gone.add(e)
      } else cur = e
    }
  }
  for (let i = elements.length - 1; i >= 0; i--) if (gone.has(elements[i])) elements.splice(i, 1)
}

function toDraft(s, raw) {
  const notes = { fonts: new Set(), stretch: new Set(), clip: new Set(), runs: new Set(), weights: new Set() }
  const counters = new Map()
  const next = (section, kind) => {
    const k = `${section}/${kind}`
    const n = (counters.get(k) ?? 0) + 1
    counters.set(k, n)
    return `${section}-${kind}${n}`
  }
  const elements = []
  // SVG geometry of one style and one draw-order group, in a row, becomes one shape
  let run = null
  const flush = () => {
    if (!run) return
    const el = svgShape(run.rec, run.segs, next(run.rec.section, 's'))
    if (el) elements.push({ section: run.rec.section, el, meta: { cls: run.classes.join(' '), data: run.rec.data, paths: run.count } })
    run = null
  }
  for (const rec of raw.records) {
    if (rec.kind === 'svg') {
      const segs = svgSegments(rec, notes)
      const key = svgStyleKey(rec)
      if (run && run.key === key && a.merge !== 'off') {
        run.segs.push(...segs)
        run.count++
        if (!run.classes.includes(rec.cls)) run.classes.push(rec.cls)
      } else {
        flush()
        run = { key, rec, segs: [...segs], count: 1, classes: [rec.cls] }
      }
      continue
    }
    flush()
    if (rec.kind === 'text') {
      for (const el of textElements(rec, next(rec.section, 't'), notes)) {
        if (rec.link) el.link = { url: rec.link }
        elements.push({ section: rec.section, el, meta: { tag: rec.tag, cls: rec.cls } })
      }
    } else if (rec.kind === 'svgtext') {
      elements.push({ section: rec.section, el: svgText(rec, next(rec.section, 'x'), notes), meta: { cls: rec.cls, data: rec.data } })
    } else if (rec.kind === 'box') {
      const id = next(rec.section, rec.pseudo ? 'p' : 'b')
      if (!rec.empty)
        for (const el of boxElements(rec, id))
          elements.push({ section: rec.section, el, meta: { tag: rec.tag, cls: rec.cls, image: rec.image, transform: rec.transform } })
    }
  }
  flush()
  mergeRules(elements)
  return {
    site: s,
    width: 1440,
    viewport: 900,
    height: raw.height,
    background: colour(raw.background),
    bodyImage: raw.bodyImage,
    sections: raw.sections,
    svgs: raw.svgs,
    elements,
    report: {
      ...raw.report,
      fonts: [...notes.fonts],
      stretch: [...notes.stretch],
      weights: [...notes.weights],
      clip: [...notes.clip],
      runs: [...notes.runs],
      counts: Object.fromEntries(
        raw.sections.map((sec) => [sec.key, elements.filter((e) => e.section === sec.key).length]),
      ),
    },
  }
}

async function extract(s) {
  const plan = await loadPlan(s, { required: false })
  const raw = await withSite(
    s,
    async (page) => {
      // the plan may put the page in the state the template shows (accordions open …)
      // twice, apart: a script that starts late (a module) may reset what the first set
      for (const _ of [1, 2])
        if (plan.prepare) {
          await page.evaluate(plan.prepare)
          await page.waitForTimeout(500)
        }
      return page.evaluate(collectPage)
    },
    { reduced: true },
  )
  const draft = toDraft(s, raw)
  const dir = work(s)
  writeFileSync(join(dir, 'draft.json'), `${JSON.stringify(draft, null, 1)}\n`)
  const r = draft.report
  console.log(`✓ ${draft.elements.length} elements in ${draft.sections.length} sections → ${join(dir, 'draft.json')}`)
  console.log(`  sections: ${draft.sections.map((x) => `${x.key}@${x.y}+${x.height}${x.fixed ? ' fixed' : ''}${x.header ? ' header' : ''}${x.footer ? ' footer' : ''}`).join(', ')}`)
  for (const [k, v] of Object.entries(r)) {
    if (k === 'counts' || (Array.isArray(v) && !v.length)) continue
    console.log(`  ${k}: ${typeof v === 'number' ? v : JSON.stringify(v).slice(0, 600)}`)
  }
}

// ---------------------------------------------------------------- snapshot

async function snapshot(s) {
  if (!a.element || !a.out) throw new Error('snapshot needs --element and --out')
  const remove = a.remove ? String(a.remove).split(',').map((x) => x.trim()) : []
  const shot = await withSite(
    s,
    (page) => page.evaluate(snapshotSvg, { selector: a.element, remove }),
    { reduced: true },
  )
  const html = `<!doctype html>
<!-- SPDX-License-Identifier: MIT -->
<!-- Adapted from TheGallery/sites/${s}/index.html (MIT, Copyright (c) 2026 Kyle Provost):
     the SVG at "${a.element}"${remove.length ? `, without ${remove.join(', ')}` : ''} and its text, in its
     final state, with the site's computed styles inlined. ${a.note ?? ''}
     Render: node tools/images/art.mjs <this file> --size ${shot.width}x${shot.height} --scale 1.5 --transparent -->
<html><head><meta charset="utf-8"><style>html,body{margin:0;background:transparent}svg{display:block}</style></head>
<body>
${shot.svg}
<script>window.__artReady = true</script>
</body></html>
`
  writeFileSync(a.out, html)
  console.log(`✓ ${a.out} (${shot.width}×${shot.height}, ${(html.length / 1024).toFixed(0)} KB)`)
}

// ---------------------------------------------------------------- plans

/** a site's plan: sites/<site>.mjs (default export), the import's per-site decisions */
async function loadPlan(s, { required = true } = {}) {
  const file = join(here, 'sites', `${s}.mjs`)
  if (!existsSync(file)) {
    if (required) throw new Error(`no plan: ${file} (see README.md, The plan file)`)
    return {}
  }
  return (await import(pathToFileURL(file).href)).default
}

// ---------------------------------------------------------------- build

async function build(s) {
  const plan = await loadPlan(s)
  const draft = JSON.parse(readFileSync(join(work(s), 'draft.json'), 'utf8'))
  const id = galleryId(s, SITES.sites)
  const file = join(TEMPLATES_ROOT, 'templates', `${id}.json`)
  if (existsSync(file) && !a.force) throw new Error(`${file} exists (it is hand-finished); --force rebuilds it`)
  // drop: element ids, or { section, id, cls, data, type } regular expressions on the draft
  const matches = (rule, e) =>
    typeof rule === 'string'
      ? rule === e.el.id
      : Object.entries(rule).every(([k, re]) => {
          const v = k === 'section' ? e.section : k === 'id' ? e.el.id : k === 'type' ? e.el.type : k === 'svg' ? String(!!e.meta?.paths) : k === 'data' ? JSON.stringify(e.meta?.data ?? {}) : e.meta?.[k] ?? ''
          return new RegExp(re).test(String(v))
        })
  draft.elements = draft.elements.filter((e) => !(plan.drop ?? []).some((rule) => matches(rule, e)))
  const pages = restack(draft, plan).map((p) => ({
    id: p.id,
    name: p.name,
    role: p.role,
    height: plan.pageHeights?.[p.id] ?? Math.ceil(p.height / 10) * 10,
    background: plan.background ?? draft.background,
    elements: p.elements,
  }))
  // nav links: the plan maps the site's #anchors to pages, and to sections in them
  mapLinks(pages, plan)
  const t = {
    id,
    name: plan.name,
    category: 'website',
    author: plan.author,
    tags: plan.tags,
    width: 1440,
    height: 900,
    palette: [],
    description: plan.description,
    styles: plan.styles,
    looks: plan.looks,
    // until the translator writes them (TODO.md), the names stand in, marked for them
    i18n: plan.i18n ?? {
      zh: { name: plan.name, tags: ['TRANSLATE', ...plan.tags.slice(0, 2)] },
      fr: { name: plan.name, tags: ['TRANSLATE', ...plan.tags.slice(0, 2)] },
    },
    source: {
      collection: 'TheGallery',
      site: s,
      url: `https://github.com/GuyWithTwoCats/TheGallery/tree/main/sites/${s}`,
      license: 'MIT',
      copyright: 'Copyright (c) 2026 Kyle Provost',
    },
    notes: plan.notes ?? [],
    pages,
  }
  const unused = applyReplacements(t, plan.replace ?? [])
  if (unused.length) console.warn(`  ! replacements that matched nothing: ${unused.join(' | ')}`)
  // the hand finish: the plan's own edits, so a rebuild repeats them
  if (plan.finish) await plan.finish(t, { draft, plan, find: (id) => findElement(t, id) })
  // roles the plan names (display type the inference would call body or UI text)
  const named = new Map(Object.entries(plan.roles ?? {}))
  const assign = (els) => {
    for (const el of els) {
      if (named.has(el.id)) el.role = named.get(el.id)
      if (el.type === 'group') assign(el.children)
    }
  }
  for (const page of t.pages) assign(page.elements)
  // the palette: every colour used, in order of first use (AUTHORING.md rule 4)
  const seen = new Set(plan.palette ?? [])
  JSON.stringify(t.pages, (k, v) => {
    if (typeof v === 'string') {
      const hex = /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null
      const m = /^rgba\((\d+), (\d+), (\d+)/.exec(v)
      const c = hex ?? (m ? `#${m.slice(1, 4).map((x) => Number(x).toString(16).padStart(2, '0')).join('')}` : null)
      if (c) seen.add(c)
    }
    return v
  })
  t.palette = [...seen]
  // the creation time is set once: a rebuild (--force) keeps the old file's
  // (template-semantics.md, Creation time)
  const previous = existsSync(file) ? readFileSync(file, 'utf8') : null
  writeFileSync(file, carryCreated(`${JSON.stringify(t, ordered, 2)}\n`, previous))
  // roles and decoration kinds the finish did not set (AUTHORING.md, Roles), then the
  // topbar's nav states and the hover policy (AUTHORING.md, Websites)
  for (const tool of ['infer-roles.mjs', 'infer-deco.mjs', 'nav-states.mjs', 'hover-policy.mjs'])
    execFileSync(process.execPath, [join(TEMPLATES_ROOT, 'tools', tool), id, '--write'], { stdio: 'ignore' })
  console.log(`✓ ${file}: ${pages.map((p) => `${p.id} ${p.height}px`).join(', ')}`)
}

/** element keys in the house order: id, role and its kin first (AUTHORING.md, Roles) */
const FIRST = ['id', 'role', 'section', 'deco', 'ornamentKind', 'name', 'type']
function ordered(key, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !('type' in value) || !('id' in value))
    return value
  const out = {}
  for (const k of FIRST) if (k in value) out[k] = value[k]
  for (const [k, v] of Object.entries(value)) if (!(k in out)) out[k] = v
  return out
}

/** an element by id on any page (the first page that has it), with its group */
function findElement(t, id) {
  for (const page of t.pages) {
    const walk = (els, parent) => {
      for (const el of els) {
        if (el.id === id) return { el, parent, page }
        if (el.type === 'group') {
          const hit = walk(el.children, el)
          if (hit) return hit
        }
      }
    }
    const hit = walk(page.elements, null)
    if (hit) return hit
  }
  throw new Error(`no element "${id}"`)
}

// ---------------------------------------------------------------- compare

async function compare(s) {
  const plan = await loadPlan(s)
  const id = galleryId(s, SITES.sites)
  const out = a.out ?? work(s)
  mkdirSync(out, { recursive: true })
  const pairs = plan.compare
  // the site in the template's state (the plan's prepare), so depths line up
  const originals = await shots(s, pairs.map((p) => p.at), join(work(s), 'shots'), {
    prepare: plan.prepare,
  })
  const template = inlineAssetsForRender(
    JSON.parse(readFileSync(join(TEMPLATES_ROOT, 'templates', `${id}.json`), 'utf8')),
  )
  const ours = []
  await withRenderPage(async (page) => {
    const cache = new Map()
    for (const p of pairs) {
      const i = template.pages.findIndex((pg) => pg.id === p.page)
      if (i < 0) throw new Error(`compare: no page "${p.page}"`)
      if (!cache.has(i)) {
        await page.setViewportSize({ width: 1440, height: template.pages[i].height })
        await page.evaluate(([tpl, idx]) => window.__renderPage(tpl, idx, {}), [template, i])
        await page.waitForTimeout(400)
        cache.set(i, await page.locator('#artboard-page').screenshot({ timeout: 180_000 }))
      }
      ours.push({ png: cache.get(i), y: p.y, label: `${id} · ${p.page} @ ${p.y}` })
    }
  })
  const browser = await launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1460, height: 400 } })
    // the sheet loads its pictures from files: inline data URLs of tall pages time out
    // under load
    const sheet = join(out, `${s}-contact`)
    mkdirSync(sheet, { recursive: true })
    const rows = pairs
      .map((p, i) => {
        const mine = join(sheet, `ours-${i}.png`)
        writeFileSync(mine, ours[i].png)
        return `<div class="row"><figure><img src="${pathToFileURL(originals[i]).href}"><figcaption>TheGallery/${s} @ ${p.at}${p.label ? ` — ${p.label}` : ''}</figcaption></figure>
<figure><div class="crop"><img style="top:-${ours[i].y / 2}px" src="${pathToFileURL(mine).href}"></div><figcaption>${ours[i].label}</figcaption></figure></div>`
      })
      .join('\n')
    writeFileSync(join(sheet, 'index.html'), `<!doctype html><style>
      body{margin:0;padding:10px;background:#222;font:13px/1.3 system-ui,sans-serif;color:#ddd}
      .row{display:flex;gap:10px;margin-bottom:12px} figure{margin:0;width:720px}
      figure>img{width:720px;height:450px;display:block;object-fit:cover;object-position:top}
      .crop{position:relative;width:720px;height:450px;overflow:hidden;background:#000}
      .crop img{position:absolute;left:0;width:720px}
      figcaption{padding:4px 0}</style>${rows}`)
    await page.goto(pathToFileURL(join(sheet, 'index.html')).href, { timeout: 180_000 })
    await page.waitForTimeout(300)
    const file = join(out, `${s}-contact.png`)
    await page.screenshot({ path: file, fullPage: true, timeout: 180_000 })
    console.log(`✓ ${file}`)
  } finally {
    await browser.close()
  }
}

// ----------------------------------------------------------------

const commands = {
  serve: async () => {
    const srv = await serve(galleryRoot(), Number(a.port ?? 4188))
    console.log(`serving ${galleryRoot()} at ${srv.url}sites/<site>/  (Ctrl+C stops)`)
    await new Promise(() => {})
  },
  shots: () =>
    shots(site, String(a.at ?? '0').split(',').map(Number), a.out ?? join(work(site), 'shots')),
  extract: () => extract(site),
  snapshot: () => snapshot(site),
  build: () => build(site),
  compare: () => compare(site),
}
if (!commands[command] || (command !== 'serve' && !site)) {
  console.error('usage: gallery.mjs serve|shots|extract|snapshot|build|compare <site> [options]; see README.md')
  process.exit(2)
}
await commands[command]()
