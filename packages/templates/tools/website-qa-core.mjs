// SPDX-License-Identifier: MIT
/**
 * The website template QA scan's judgement (docs/spec/quality.md, Website template QA scan):
 * pure functions over what `website-qa-page.mjs` measures in the browser and over the
 * screenshots' pixels. `website-qa.mjs` drives the browser.
 */
import { CONTRAST, contrast, rgbToHex } from '../../stylepick/src/core/color.ts'
import { overrideAt } from '../../artboard/src/layout/breakpoints.ts'

/** a pixel counts as ink where the shot with the text and the one without differ this much */
export const INK_DIFF = 60
/** text below this many px at 320 px */
export const MIN_TEXT = 12
/** tap targets: WCAG 2.5.5 (AAA) size; below `TAP_MIN` they also fail 2.5.8 (AA) */
export const TAP = 44
export const TAP_MIN = 24

/** WCAG large text: 24 px, or 18.66 px bold */
export const isLarge = (size, weight) => size >= 24 || (size >= 18.66 && weight >= 700)
export const needed = (size, weight) => (isLarge(size, weight) ? CONTRAST.large : CONTRAST.body)

const hex = (rgb) => rgbToHex(rgb.map((v) => Math.max(0, Math.min(1, v / 255))))

/**
 * The ids a template hides at phone width on purpose: an element whose phone override (tablet
 * cascading) is `hidden`, or which sits in a group that collapses into a menu or an accordion
 * there (the export shows those groups' links and texts in a `<details>` instead), with
 * everything inside them. `id → reason`.
 */
export function deliberatePhone(template) {
  const out = new Map()
  const walk = (els, inherited) => {
    for (const el of els) {
      const o = overrideAt(el.responsive, 'phone')
      const reason =
        inherited ??
        (o.hidden
          ? 'hidden at phone'
          : o.collapse
            ? 'menu at phone'
            : o.accordion
              ? 'accordion at phone'
              : null)
      if (reason) out.set(el.id, reason)
      if (el.type === 'group') walk(el.children ?? [], reason)
    }
  }
  for (const p of template.pages ?? []) walk(p.elements ?? [], null)
  return out
}

/** the area two rect lists share (`{x, y, w, h}` each) */
export function sharedArea(a, b) {
  let n = 0
  for (const r of a)
    for (const s of b) {
      const w = Math.min(r.x + r.w, s.x + s.w) - Math.max(r.x, s.x)
      const h = Math.min(r.y + r.h, s.y + s.h) - Math.max(r.y, s.y)
      if (w > 0 && h > 0) n += w * h
    }
  return n
}
const area = (rs) => rs.reduce((n, r) => n + r.w * r.h, 0)

/** an element shown in a layout (`website-qa-page.mjs` `layoutOf`): drawn, sized, on the page, not covered */
export const shown = (e, vw) =>
  e.vis &&
  e.w > 1 &&
  e.h > 1 &&
  (e.inScroller || (e.x + e.w > 0 && e.x < vw)) &&
  (e.inkShown ?? 1) > 0.25 &&
  (e.covered ?? 0) < 0.6

/**
 * Section A (320 px): the findings of the 320 px layout against the 1280 px and 390 px ones.
 * `deliberate` is `deliberatePhone(template)`. Each finding: `{ kind, id, … measured }`.
 */
export function narrowFindings(l1280, l390, l320, deliberate = new Map()) {
  const out = []
  const vw = l320.vw
  if (l320.sw > vw + 1) {
    const wide = l320.els
      .filter((e) => e.vis && e.w > 0 && e.x + e.w > vw + 1 && !e.inScroller)
      .sort((a, b) => b.x + b.w - (a.x + a.w))
    out.push({
      kind: 'hscroll',
      id: wide[0]?.id ?? null,
      scrollWidth: l320.sw,
      viewport: vw,
      widest: wide.slice(0, 5).map((e) => `${e.id} → ${Math.round(e.x + e.w)}`),
      box: wide[0] ? boxOf(wide[0]) : null,
    })
  }
  const at = (l) => new Map(l.els.map((e) => [e.id, e]))
  const [d, m, p] = [at(l1280), at(l390), at(l320)]
  // elements lost: texts, pictures and links shown at 1280 and not at 320
  for (const e of l1280.els) {
    if (!(e.type === 'text' || e.type === 'image' || e.link)) continue
    if (!shown(e, l1280.vw)) continue
    const q = p.get(e.id)
    if (q && shown(q, vw)) continue
    const at390 = m.get(e.id)
    const why = !q ? 'not in the page' : whyLost(q, vw)
    const reason = deliberate.get(e.id)
    out.push({
      kind: reason ? 'lost-deliberate' : at390 && shown(at390, l390.vw) ? 'lost-at-320' : 'lost',
      id: e.id,
      type: e.type,
      why,
      ...(reason ? { reason } : {}),
      text: e.text,
      box: q && q.w > 0 ? boxOf(q) : null,
      box1280: boxOf(e),
    })
  }
  for (const e of l320.els) {
    if (e.type !== 'text' || !shown(e, vw)) continue
    if (e.clippedBy && !d.get(e.id)?.clippedBy)
      out.push({ kind: 'text-clipped', id: e.id, by: e.clippedBy, text: e.text, box: boxOf(e) })
    if (e.fontSize > 0 && e.fontSize < MIN_TEXT)
      out.push({
        kind: 'text-small',
        id: e.id,
        fontSize: round(e.fontSize),
        text: e.text,
        box: boxOf(e),
      })
  }
  // overlaps new at 320: text over text, text over a picture
  const texts = l320.els.filter((e) => e.type === 'text' && shown(e, vw) && e.ink?.length)
  const pics = l320.els.filter((e) => e.type === 'image' && shown(e, vw))
  const before = (a, b) => {
    const [x, y] = [d.get(a.id), d.get(b.id)]
    if (!x || !y || !shown(x, l1280.vw) || !shown(y, l1280.vw)) return 0
    return sharedArea(x.ink ?? [x], y.ink ?? [y])
  }
  // a fixed or sticky box moves with the window: its page position holds at one scroll only
  const apart = (a, b) => !!a.pinned !== !!b.pinned
  for (let i = 0; i < texts.length; i++)
    for (let j = i + 1; j < texts.length; j++) {
      const [a, b] = [texts[i], texts[j]]
      if (apart(a, b)) continue
      const s = sharedArea(a.ink, b.ink)
      const small = Math.min(area(a.ink), area(b.ink))
      if (s > 0.08 * small && s > 12 && before(a, b) < 0.02 * small)
        out.push({
          kind: 'overlap-text',
          id: a.id,
          with: b.id,
          share: round(s / small),
          text: a.text,
          box: unionBox([boxOf(a), boxOf(b)]),
        })
    }
  for (const t of texts)
    for (const pic of pics) {
      if (pic.inside?.includes(t.id) || t.inside?.includes(pic.id) || apart(t, pic)) continue
      const s = sharedArea(t.ink, [pic])
      const ink = area(t.ink)
      if (s > 0.15 * ink && before(t, pic) < 0.02 * ink)
        out.push({
          kind: 'overlap-picture',
          id: t.id,
          with: pic.id,
          share: round(s / ink),
          text: t.text,
          box: unionBox([boxOf(t), boxOf(pic)]),
        })
    }
  // tap targets
  for (const t of l320.targets) {
    if (!t.vis || t.inline || t.w <= 0) continue
    const small = Math.min(t.w, t.h)
    if (small < TAP)
      out.push({
        kind: 'tap-small',
        id: t.id,
        size: `${Math.round(t.w)}×${Math.round(t.h)}`,
        aa: small >= TAP_MIN,
        text: t.text,
        box: boxOf(t),
      })
  }
  return out
}

function whyLost(e, vw) {
  if (!e.vis) return e.why ?? 'not drawn'
  if (e.w <= 1 || e.h <= 1) return `zero size ${Math.round(e.w)}×${Math.round(e.h)}`
  if (e.x + e.w <= 0 || e.x >= vw) return `off screen at x ${Math.round(e.x)}`
  if ((e.inkShown ?? 1) <= 0.25) return `clipped by ${e.clippedBy ?? 'an ancestor'}`
  return `covered by ${e.coveredBy ?? 'another element'}`
}

const round = (n) => Math.round(n * 100) / 100
export const boxOf = (e) => ({
  x: Math.round(e.x),
  y: Math.round(e.y),
  w: Math.round(e.w),
  h: Math.round(e.h),
})
export function unionBox(bs) {
  const b = bs.filter(Boolean)
  if (!b.length) return null
  const x = Math.min(...b.map((r) => r.x))
  const y = Math.min(...b.map((r) => r.y))
  return {
    x,
    y,
    w: Math.max(...b.map((r) => r.x + r.w)) - x,
    h: Math.max(...b.map((r) => r.y + r.h)) - y,
  }
}

/**
 * The ink of a text in a pair of screenshots (`{ width, height, data }` RGBA, the same size):
 * `vis` with the text, `hid` with all text transparent; `rects` the text's line boxes in the
 * shots' pixels. Returns the ink pixel count, the share of the rects' pixels, the ground's
 * mean colour under the glyphs (the whole rects' when there is too little ink: the
 * texture-aware mean `tileColour` takes) and the ink's colour (the pixels that differ most).
 */
export function inkOf(vis, hid, rects) {
  let n = 0
  let total = 0
  const ink = []
  const g = [0, 0, 0]
  const all = [0, 0, 0]
  for (const r of rects) {
    const x0 = Math.max(0, Math.floor(r.x))
    const y0 = Math.max(0, Math.floor(r.y))
    const x1 = Math.min(vis.width, Math.ceil(r.x + r.w))
    const y1 = Math.min(vis.height, Math.ceil(r.y + r.h))
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const i = (y * vis.width + x) * 4
        const dd =
          Math.abs(vis.data[i] - hid.data[i]) +
          Math.abs(vis.data[i + 1] - hid.data[i + 1]) +
          Math.abs(vis.data[i + 2] - hid.data[i + 2])
        total++
        for (let c = 0; c < 3; c++) all[c] += hid.data[i + c]
        if (dd > INK_DIFF) {
          n++
          for (let c = 0; c < 3; c++) g[c] += hid.data[i + c]
          ink.push([dd, vis.data[i], vis.data[i + 1], vis.data[i + 2]])
        }
      }
  }
  if (!total) return null
  const enough = n >= 12
  const ground = enough ? g.map((v) => v / n) : all.map((v) => v / total)
  // the ink's own colour: the quarter of its pixels that differ most (glyph cores, not edges)
  ink.sort((a, b) => b[0] - a[0])
  const core = ink.slice(0, Math.max(1, Math.ceil(ink.length / 4)))
  const colour =
    core.length && enough
      ? [1, 2, 3].map((c) => core.reduce((s, p) => s + p[c], 0) / core.length)
      : null
  return { ink: n, share: n / total, ground: hex(ground), colour: colour ? hex(colour) : null }
}

/**
 * The colour a text is drawn in: its computed colour when it is plain and opaque (exact for
 * thin type, whose pixels are all edge), else the ink's pixels.
 */
export const textColour = (computed, measured) =>
  computed?.plain ? computed.hex : (measured ?? computed?.hex ?? null)

/**
 * Section C: a text's contrast against what is drawn behind it. `t` from `layoutOf` (font
 * size, weight, computed colour), `m` from `inkOf`. Null when it reads well.
 */
export function contrastFinding(t, m) {
  if (!m) return null
  const fg = textColour(t.colour, m.colour)
  if (!fg) return null
  const ratio = contrast(fg, m.ground)
  const need = needed(t.fontSize, t.weight)
  // no ink at all where a text has letters: drawn in the ground's own colour, or covered
  if (m.ink < 3 && ratio < 1.5)
    return { kind: 'same-colour', ratio: round(ratio), need, fg, bg: m.ground }
  if (ratio >= need) return null
  return {
    kind: ratio < 1.5 ? 'same-colour' : 'low-contrast',
    ratio: round(ratio),
    need,
    fg,
    bg: m.ground,
  }
}

/** the parts of a style snapshot (`website-qa-page.mjs` `styleOf`) a hover can change */
const EFFECTS = {
  colour: ['color'],
  fill: ['backgroundColor', 'backgroundImage', 'fillPart'],
  underline: ['textDecorationLine', 'markPart', 'borderBottom'],
  transform: ['transform', 'translate', 'scale', 'rotate'],
  shadow: ['boxShadow', 'filter'],
  outline: ['outline'],
}

/** the effects that differ between two snapshots of a target and its texts */
export function effectsOf(before, after) {
  const out = []
  for (const [name, keys] of Object.entries(EFFECTS))
    if (before.some((b, i) => keys.some((k) => after[i] && b[k] !== after[i][k]))) out.push(name)
  return out
}

/**
 * Section B: one link or button in a state (hover or focus) against at rest. `m0`/`m1` are
 * `inkOf` the target's texts at rest and in the state, `t` the target (`hoverTargets`) with
 * the state's computed text colour, `cover` what `coverOf` found on the text's glyphs, `effects`
 * `effectsOf`, `bumps` the texts the target newly runs into.
 */
export function stateFindings(state, t, m0, m1, cover, effects, bumps) {
  const out = []
  if (!m0 || !m1) return out
  const base = { state, id: t.id, text: t.text }
  const lost = m0.ink >= 20 && m1.ink < 0.4 * m0.ink
  if (lost || cover)
    out.push({
      ...base,
      kind: cover ? 'hover-covers-text' : 'hover-hides-text',
      inkBefore: m0.ink,
      inkAfter: m1.ink,
      ...(cover ? { coveredBy: cover } : {}),
    })
  else {
    const fg1 = textColour(t.colourAfter, m1.colour)
    const fg0 = textColour(t.colour, m0.colour)
    if (fg1) {
      const r1 = contrast(fg1, m1.ground)
      const r0 = fg0 ? contrast(fg0, m0.ground) : 21
      const need = needed(t.fontSize, t.weight)
      if (r1 < need && r1 < r0 - 0.25)
        out.push({
          ...base,
          kind: 'hover-low-contrast',
          ratio: round(r1),
          before: round(r0),
          need,
          fg: fg1,
          bg: m1.ground,
        })
    }
  }
  if (bumps.length || effects.length >= 4)
    out.push({
      ...base,
      kind: 'hover-stacked',
      effects,
      ...(bumps.length ? { runsInto: bumps } : {}),
    })
  return out
}

/**
 * Right-to-left gutters (docs/spec/quality.md): on a page laid out right to left, a text whose
 * letters touch a side of the window (within 2 px) while it keeps at least 16 px on the other:
 * its frame's padding or its margin stayed on the side a left-to-right page has it.
 * `side` is `start` (the right) or `end` (the left).
 */
export function rtlEdgeFindings(lay) {
  if (lay?.dir !== 'rtl') return []
  const out = []
  for (const e of lay.els) {
    if (e.type !== 'text' || !e.vis || e.inScroller || !e.ink?.length || (e.inkShown ?? 1) < 0.9)
      continue
    const b = /** @type {{ x: number, y: number, w: number, h: number }} */ (unionBox(e.ink))
    if (b.w >= 0.9 * lay.vw) continue
    const left = b.x
    const right = lay.vw - (b.x + b.w)
    const side = right <= 2 && left >= 16 ? 'start' : left <= 2 && right >= 16 ? 'end' : null
    if (side)
      out.push({
        kind: 'rtl-edge',
        id: e.id,
        text: e.text,
        side,
        gap: Math.round(side === 'start' ? left : right),
        box: b,
      })
  }
  return out
}

/** the findings that count as problems (deliberate hiding and buttons with no link yet are
 * listed but not counted) */
export const counts = (f) => f.kind !== 'lost-deliberate' && f.kind !== 'button-without-link'

const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
  )

/** the contact sheet: one card per finding with its crops (paths relative to the sheet) */
export function contactSheet(report) {
  const cards = []
  for (const t of report.templates)
    for (const f of t.findings) {
      const shots = (f.shots ?? [])
        .map(
          (s) =>
            `<figure><img loading="lazy" src="${esc(s.src)}" alt=""><figcaption>${esc(s.label)}</figcaption></figure>`,
        )
        .join('')
      const facts = Object.entries(f)
        .filter(
          ([k]) =>
            ![
              'shots',
              'kind',
              'page',
              'width',
              'scheme',
              'template',
              'box',
              'box1280',
              'verdict',
            ].includes(k),
        )
        .map(([k, v]) => `<b>${esc(k)}</b> ${esc(typeof v === 'object' ? JSON.stringify(v) : v)}`)
        .join(' · ')
      cards.push(
        `<section class="card ${counts(f) ? '' : 'quiet'}" data-kind="${esc(f.kind)}"><h3>${esc(f.kind)}${f.verdict ? ` <i>${esc(f.verdict)}</i>` : ''}</h3><p class="where">${esc(t.id)} · ${esc(f.page)} · ${esc(f.width)} px${f.scheme ? ` · ${esc(f.scheme)}` : ''}</p><p>${facts}</p><div class="shots">${shots}</div></section>`,
      )
    }
  const kinds = [...new Set(report.templates.flatMap((t) => t.findings.map((f) => f.kind)))].sort()
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Website QA contact sheet</title>
<style>body{font:13px/1.4 system-ui,sans-serif;margin:16px;background:#f4f4f2;color:#1a1a1a}.card{background:#fff;border:1px solid #ddd;border-radius:8px;padding:10px 12px;margin:0 0 12px}.card.quiet{opacity:.55}h3{margin:0 0 4px;font-size:14px}h3 i{font-weight:400;color:#a33}.where{color:#555;margin:0 0 4px}.shots{display:flex;gap:10px;flex-wrap:wrap}figure{margin:0}figure img{max-width:420px;max-height:320px;border:1px solid #ccc;display:block}figcaption{color:#666;font-size:12px}nav a{margin-right:8px}</style></head><body>
<h1>Website QA: ${report.templates.length} templates, ${report.templates.reduce((n, t) => n + t.findings.filter(counts).length, 0)} findings</h1>
<nav>${kinds.map((k) => `<a href="#" onclick="document.querySelectorAll('.card').forEach(c=>c.hidden=c.dataset.kind!=='${k}');return false">${k}</a>`).join('')}<a href="#" onclick="document.querySelectorAll('.card').forEach(c=>c.hidden=false);return false">all</a></nav>
${cards.join('\n')}</body></html>`
}

/** a menu link needs this contrast with the panel under it (WCAG AA, body text) */
export const MENU_CONTRAST = CONTRAST.body

/**
 * An opened collapsed-nav menu (`menuPanel`): `menu-off-screen` when its panel or a link
 * runs past a side of the window (1 px slack), or a link's middle cannot be tapped (clipped
 * or covered) while the panel cannot scroll to it; `menu-low-contrast` with the worst link
 * under 4.5:1 on its ground.
 */
export function menuFindings(m) {
  if (!m) return []
  const out = []
  const id = m.id
  const sides = []
  const boxes = [m.panel, ...m.links.map((l) => l.box)].filter(Boolean)
  if (boxes.some((b) => b.x < -1)) sides.push('start')
  if (boxes.some((b) => b.x + b.w > m.vw + 1)) sides.push('end')
  const lost = m.links.filter((l) => !l.reached && !(l.offscreenY && m.scrolls) && !l.offscreenY)
  if (sides.length || lost.length)
    out.push({
      kind: 'menu-off-screen',
      id,
      ...(sides.length ? { side: sides.join(', ') } : {}),
      ...(lost.length ? { unreachable: lost.map((l) => l.text) } : {}),
      box: m.panel,
    })
  let worst = null
  for (const l of m.links) {
    if (!l.fg || !l.bg) continue
    const ratio = contrast(l.fg, l.bg)
    if (ratio < MENU_CONTRAST && (!worst || ratio < worst.ratio)) worst = { ratio, l }
  }
  if (worst)
    out.push({
      kind: 'menu-low-contrast',
      id,
      text: worst.l.text,
      ratio: Math.round(worst.ratio * 100) / 100,
      need: MENU_CONTRAST,
      fg: worst.l.fg,
      bg: worst.l.bg,
      box: m.panel,
    })
  return out
}

/**
 * Empty space in a section is too large past this many of its body size and px (at 1440 px):
 * `before` a heading (a text at least `HEADING`× the body: a designed break), `within` a run
 * of content (a heading and what it heads, list items, a text and its picture). Calibrated
 * on 20 random website templates and on website-jeonju-evening-verse-site-g6065, whose
 * heading-to-cards and checklist-item gaps (16.8× and 7.7× an 18 px body) are too large.
 */
export const GAP = { within: { em: 7, px: 130 }, before: { em: 14, px: 240 } }
export const HEADING = 1.25

/**
 * Empty vertical space inside a section (`sectionBlocks`): the blocks are swept top to bottom
 * and each stretch no block covers across the whole section is a gap; `gap-too-large` when one
 * exceeds `GAP` for its place, the body size being the section's median text size (at least
 * 14 px). `text` names the blocks either side.
 */
export function gapFindings(sections, limits = GAP) {
  const out = []
  for (const s of sections) {
    const blocks = [...s.blocks].sort((a, b) => a.y - b.y)
    if (blocks.length < 2) continue
    const sizes = blocks
      .filter((b) => b.fontSize > 0)
      .map((b) => b.fontSize)
      .sort((a, b) => a - b)
    const body = Math.max(14, sizes.length ? sizes[Math.floor((sizes.length - 1) / 2)] : 16)
    let bottom = blocks[0].y + blocks[0].h
    let last = blocks[0]
    for (const b of blocks.slice(1)) {
      const gap = b.y - bottom
      const { em, px } = b.fontSize >= HEADING * body ? limits.before : limits.within
      if (gap > em * body && gap > px)
        out.push({
          kind: 'gap-too-large',
          id: s.id,
          text: `${last.id} → ${b.id}`,
          gap: Math.round(gap),
          body: Math.round(body * 10) / 10,
          above: last.id,
          below: b.id,
          box: { x: 0, y: bottom, w: 1440, h: gap },
        })
      if (b.y + b.h > bottom) {
        bottom = b.y + b.h
        last = b
      }
    }
  }
  return out
}
