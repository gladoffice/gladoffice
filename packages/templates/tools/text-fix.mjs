#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Repairs the visible faults tools/text-breaks.mjs finds (a number or word split across lines,
 * ink that runs out of a fixed box by a tenth or more, ink that meets another text's ink),
 * with the smallest change that makes the finding go and adds none: widen the box (as the text
 * is aligned), heighten it, else a smaller size (never below the least readable size, never by
 * more than 14 %; a row of same-style texts shares the size), else a manual line break at a
 * word boundary, else a nudge of a few px. Wording is never touched. Each candidate is drawn
 * with the real renderer and judged by the same detector; a text box never leaves the shape it
 * sits in. What no candidate repairs is listed in unfixed.json for a design judgement.
 *
 *   node tools/text-fix.mjs --out DIR --findings report.json [--ids a,b] [--write] [--smaller-first]
 *
 * `report.json` is the text-breaks report (rows of kind, template, page, id, with…); without
 * `--write` nothing in the templates changes. Output: fixed.json (one entry per change),
 * unfixed.json, pages.json (the list for tools/before-after.mjs). A website or app is settled
 * afterwards (tools/settle-geometry.mjs), which this tool does not run.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TEMPLATES_ROOT, viewportOf, withRenderPage } from './lib/browser.mjs'
import { FILMS, acceptedPairs, readAccepted } from './lib/ink-collisions.mjs'
import { setAt, setScalarsAt } from './lib/json-text-edit.mjs'
import { readTemplate } from './lib/sample-renders.mjs'
import { CORE, autoHeightIds, findInPage } from './lib/text-breaks-page.mjs'

// overlaps the design layers on purpose (tools/accepted-overlaps.json)
const ACCEPTED = readAccepted()
const rest = process.argv.slice(2)
const opt = (k) => {
  const i = rest.indexOf(k)
  return i >= 0 ? rest[i + 1] : undefined
}
const out = opt('--out')
const findingsFile = opt('--findings')
if (!out || !findingsFile) {
  console.error(
    'usage: node tools/text-fix.mjs --out DIR --findings report.json [--ids a,b] [--write] [--smaller-first]',
  )
  process.exit(2)
}
mkdirSync(out, { recursive: true })
const write = rest.includes('--write')
const only = opt('--ids')?.split(',')
/** a laid-out one-word text takes a smaller size before it takes no wrap (for a row that no wrap upsets) */
const SMALLER_FIRST = rest.includes('--smaller-first')

const VISIBLE_ORDER = ['breaks-number', 'breaks-word', 'overflows-box', 'overlaps-text']
const VISIBLE = new Set(VISIBLE_ORDER)
/** the web categories keep their own least size */
const WEB = new Set(['website', 'mobile-app'])
/** the most a size is lowered, as a fraction of the size */
const MAX_SHRINK = 0.14
/** the steps of a widening or a heightening, as fractions of the box */
const STEPS = [0.04, 0.08, 0.12, 0.18, 0.25, 0.35, 0.5, 0.75, 1]
/** the clear space a repaired overlap keeps between two lines of ink, as a fraction of the short side */
const CLEAR = 0.004
/** a text box keeps this far (fraction of the short side) from a picture or shape it did not reach */
const MARGIN = 0.009
const NUDGES = [2, 3, 4, 6, 8, 10, 12, 16, 20, 24]
const round1 = (n) => Math.round(n * 10) / 10

/** the identity of a finding, the same before and after a fix (an overlap is one pair) */
const keyOf = (f) =>
  f.kind === 'overlaps-text'
    ? `overlaps-text|${[f.id, f.with].sort().join('|')}`
    : f.kind === 'overflows-box'
      ? `overflows-box|${f.id}`
      : `${f.kind}|${f.id}|${f.detail}`

/** every element of a page by id: its place in the file, the element, its page-px rectangle */
function indexPage(page) {
  const map = new Map()
  const walk = (els, base, ox, oy, trail, groups) => {
    els.forEach((el, i) => {
      const path = [...base, i]
      const abs = { x: ox + el.x, y: oy + el.y, w: el.width, h: el.height }
      map.set(el.id, { el, path, abs, groups })
      if (el.type === 'group' && el.children)
        walk(
          el.children,
          [...path, 'children'],
          abs.x,
          abs.y,
          [...trail, el.id],
          el.autoLayout ? [...groups, abs] : groups,
        )
    })
  }
  walk(page.elements, ['elements'], 0, 0, [], [])
  return map
}

const inside = (r, c, tol = 3) =>
  r.x >= c.x - tol &&
  r.y >= c.y - tol &&
  r.x + r.w <= c.x + c.w + tol &&
  r.y + r.h <= c.y + c.h + tol

/** the area two page-px rectangles share (nothing under 2 px either way) */
function shared(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w > 2 && h > 2 ? w * h : 0
}

/**
 * whether a text box in its new place reaches further over a picture or shape (a panel
 * round it does not count), or nearer to one, than it did before
 */
function reachesNew(entry, rect, index, pageW, pageH) {
  const m = MARGIN * Math.min(pageW, pageH)
  for (const other of index.values()) {
    if (other === entry || ['text', 'group', 'line'].includes(other.el.type)) continue
    const r = other.abs
    if (r.w < 12 || r.h < 12 || r.w * r.h > 0.9 * pageW * pageH) continue
    if (inside(entry.abs, r)) continue
    const near = { x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m }
    // it may lie over a picture already, but not further over it than before
    if (shared(rect, near) > shared(entry.abs, near) + 40) return true
  }
  return false
}

/** the rectangle a text box may not leave: the page, and every shape or auto-layout group it is in */
function limitOf(entry, index, pageW, pageH, withGroups = true) {
  let box = { x: 0, y: 0, w: pageW, h: pageH }
  const cut = (c) => {
    const x = Math.max(box.x, c.x)
    const y = Math.max(box.y, c.y)
    box = {
      x,
      y,
      w: Math.min(box.x + box.w, c.x + c.w) - x,
      h: Math.min(box.y + box.h, c.y + c.h) - y,
    }
  }
  for (const other of index.values()) {
    if (other === entry || other.el.type === 'text' || other.el.type === 'group') continue
    if (other.abs.w * other.abs.h > 0.9 * pageW * pageH) continue
    if (other.abs.w < 4 || other.abs.h < 4) continue
    if (inside(entry.abs, other.abs)) cut(other.abs)
  }
  if (withGroups) for (const g of entry.groups) cut(g)
  return box
}

/** the least size a text may be lowered to */
function floorOf(t, size) {
  const short = Math.min(t.width, t.height)
  const least = WEB.has(t.category) ? 12 : Math.max(12, 0.0185 * short)
  return Math.min(size, Math.max(least, size * (1 - MAX_SHRINK)))
}

/** the other texts of a page that are this text's siblings in a row of cards (same style and id apart from digits) */
function twinsOf(entry, id, index) {
  const stem = id.replace(/\d+/g, '#')
  const style = (e) => [e.fontFamily, e.fontSize, e.fontWeight, e.color, e.role].join('|')
  const own = style(entry.el)
  return [...index.entries()]
    .filter(
      ([other, e]) =>
        other !== id &&
        e.el.type === 'text' &&
        other.replace(/\d+/g, '#') === stem &&
        style(e.el) === own,
    )
    .map(([other]) => other)
}

/** the candidates for one text: [{ how, updates: { id: { key: value } } }] */
function candidatesFor(kind, id, ctx) {
  const entry = ctx.index.get(id)
  if (!entry || entry.el.type !== 'text') return []
  const { el, abs } = entry
  const limit = limitOf(entry, ctx.index, ctx.pageW, ctx.pageH)
  const fits = (r) =>
    inside(r, limit, 0.5) && !reachesNew(entry, r, ctx.index, ctx.pageW, ctx.pageH)
  const align = el.align ?? 'left'
  const list = []
  const widen = () => {
    for (const f of STEPS) {
      const dw = Math.max(6, Math.round(abs.w * f))
      const x = align === 'center' ? el.x - dw / 2 : align === 'right' ? el.x - dw : el.x
      const r = { x: abs.x + (x - el.x), y: abs.y, w: abs.w + dw, h: abs.h }
      if (fits(r))
        list.push({
          how: 'widen',
          updates: { [id]: { x: round1(x), width: round1(el.width + dw) } },
        })
    }
  }
  const heighten = () => {
    for (const f of STEPS) {
      const dh = Math.max(4, Math.round(abs.h * f))
      const va = el.verticalAlign ?? 'top'
      const y = va === 'middle' ? el.y - dh / 2 : va === 'bottom' ? el.y - dh : el.y
      const r = { x: abs.x, y: abs.y + (y - el.y), w: abs.w, h: abs.h + dh }
      if (fits(r))
        list.push({
          how: 'heighten',
          updates: { [id]: { y: round1(y), height: round1(el.height + dh) } },
        })
    }
  }
  const reduce = () => {
    const floor = floorOf(ctx.t, el.fontSize)
    const twins = twinsOf(entry, id, ctx.index)
    for (let s = el.fontSize - 1; s >= Math.ceil(floor); s--) {
      const updates = { [id]: { fontSize: s } }
      for (const twin of twins) updates[twin] = { fontSize: s }
      list.push({ how: 'smaller', updates })
    }
  }
  // a one-word text in a laid-out row never wraps: the layout engine sizes its box, and the
  // widths it measures can fall a few px short of the drawn word
  const noWrap = () => {
    if (el.wrap !== false) list.push({ how: 'no wrap', updates: { [id]: { wrap: false } } })
  }
  const rewrap = () => {
    const text = el.text
    if (!/ /.test(text) || el.wrap === false) return
    const mid = text.length / 2
    const spots = [...text.matchAll(/ /g)].map((m) => m.index)
    spots.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))
    for (const i of spots.slice(0, 6))
      list.push({
        how: 'line break',
        updates: { [id]: { text: `${text.slice(0, i)}\n${text.slice(i + 1)}` } },
      })
  }
  const laidOut = entry.groups.length > 0
  const oneWord = !/\s/.test(String(el.text).trim())
  if ((kind === 'breaks-number' || kind === 'breaks-word') && laidOut && oneWord) {
    // the engine overrides a width written here, so no widening, and a smaller size only holds
    // while the width it measures is not short of the drawn word: no wrap goes first
    if (SMALLER_FIRST) {
      reduce()
      noWrap()
    } else {
      noWrap()
      reduce()
    }
  } else if (kind === 'breaks-number' || kind === 'breaks-word') {
    widen()
    reduce()
  } else if (kind === 'overflows-box') {
    if (el.wrap === false) widen()
    else {
      heighten()
      widen()
    }
    reduce()
    rewrap()
  } else if (kind === 'overlaps-text') {
    widen()
    reduce()
  }
  return list
}

/** the page's edits applied to a copy */
function withUpdates(t, pageIndex, updates) {
  const copy = structuredClone(t)
  const copyIndex = indexPage(copy.pages[pageIndex])
  for (const [id, keys] of Object.entries(updates)) Object.assign(copyIndex.get(id).el, keys)
  return copy
}

const fixedLog = []
const unfixed = []
const pagesList = []
const filesToWrite = []

const rows = JSON.parse(readFileSync(findingsFile, 'utf8')).filter(
  (r) => VISIBLE.has(r.kind) && (!only || only.includes(r.template)),
)
const byTemplate = new Map()
for (const r of rows) byTemplate.set(r.template, [...(byTemplate.get(r.template) ?? []), r])

await withRenderPage(
  async (page) => {
    let size = ''
    for (const [id, list] of byTemplate) {
      const original = readTemplate(id)
      let current = original
      const done = []
      for (const pageIndex of [...new Set(list.map((r) => r.page - 1))].sort((a, b) => a - b)) {
        const vp = viewportOf(current, pageIndex)
        if (`${vp.width}x${vp.height}` !== size) {
          size = `${vp.width}x${vp.height}`
          await page.setViewportSize(vp)
        }
        const detect = async (t, gap) => {
          await page.evaluate(([tpl, n]) => window.__renderPage(tpl, n), [t, pageIndex])
          const got = await page.evaluate(findInPage, {
            core: `/@fs${CORE}`,
            autoIds: autoHeightIds(t.pages[pageIndex].elements),
            overlaps: !FILMS.includes(t.category),
            gap,
            accepted: acceptedPairs(ACCEPTED, t.id),
          })
          return got.found.filter((f) => VISIBLE.has(f.kind))
        }
        // how far the line of a text that does not wrap runs past its box (px)
        const measureOverflow = (id) =>
          page.evaluate((who) => {
            const node = document.querySelector(`[data-el-id="${who}"]`)
            const inner = node?.firstElementChild
            return inner && node ? Math.max(0, inner.scrollWidth - node.clientWidth) : 0
          }, id)
        const skip = new Set()
        const blocked = new Set()
        const touched = new Set()
        let guard = 0
        for (;;) {
          if (guard++ > 40) break
          const found = await detect(current)
          // the breaks and overflows first: an overlap is often their consequence
          const rank = (k) => VISIBLE_ORDER.indexOf(k)
          const open = found
            .filter((f) => !skip.has(keyOf(f)))
            .sort((a, b) => rank(a.kind) - rank(b.kind))
          if (!open.length) break
          const f = open[0]
          const key = keyOf(f)
          const base = new Set(found.map(keyOf))
          const index = indexPage(current.pages[pageIndex])
          const page0 = index.get(f.id)
          const ctx = {
            t: current,
            index,
            pageW: vp.width,
            pageH: vp.height,
          }
          // the candidates, in order of preference
          let order
          if (f.kind === 'overlaps-text' && (blocked.has(f.id) || blocked.has(f.with))) {
            // a text of the pair is itself broken and no change mends it: the overlap follows
            skip.add(key)
            unfixed.push({
              template: id,
              category: current.category,
              page: pageIndex + 1,
              id: f.id,
              with: f.with,
              kind: f.kind,
              detail: `${f.detail} (a text of the pair is itself unfixed)`,
              text: f.text,
            })
            continue
          } else if (f.kind === 'overlaps-text') {
            const a = candidatesFor(f.kind, f.id, ctx)
            const b = candidatesFor(f.kind, f.with, ctx)
            const lower = (page0?.abs.y ?? 0) >= (index.get(f.with)?.abs.y ?? 0) ? f.id : f.with
            const upper = lower === f.id ? f.with : f.id
            const how = (list, h) => list.filter((c) => c.how === h)
            order = [
              ...how(a, 'widen'),
              ...how(b, 'widen'),
              ...how(a, 'smaller'),
              ...how(b, 'smaller'),
            ]
            for (const who of [lower, upper]) {
              const entry = index.get(who)
              if (!entry) continue
              const sign = who === lower ? 1 : -1
              const limit = limitOf(entry, index, ctx.pageW, ctx.pageH)
              for (const dy of NUDGES) {
                const r = { ...entry.abs, y: entry.abs.y + sign * dy }
                if (inside(r, limit, 0.5) && !reachesNew(entry, r, index, ctx.pageW, ctx.pageH))
                  order.push({
                    how: sign > 0 ? 'down' : 'up',
                    updates: { [who]: { y: round1(entry.el.y + sign * dy) } },
                  })
              }
            }
          } else order = candidatesFor(f.kind, f.id, ctx)
          let accepted = null
          for (const c of order) {
            const t2 = withUpdates(current, pageIndex, c.updates)
            let after
            try {
              after = await detect(t2)
            } catch {
              continue
            }
            const keys = new Set(after.map(keyOf))
            if (!keys.has(key) && [...keys].every((k) => base.has(k))) {
              // an overlap is mended only when the pair is clear of each other, not merely under
              // the scan's threshold
              if (c.how === 'no wrap') {
                const [who] = Object.keys(c.updates)
                const e = index.get(who)
                const extra = await measureOverflow(who)
                const grown =
                  (e.el.align ?? 'left') === 'center'
                    ? { ...e.abs, x: e.abs.x - extra / 2, w: e.abs.w + extra }
                    : (e.el.align ?? 'left') === 'right'
                      ? { ...e.abs, x: e.abs.x - extra, w: e.abs.w + extra }
                      : { ...e.abs, w: e.abs.w + extra }
                // a group that hugs the word is as wide as the word: only the page and shapes limit it
                if (extra > 1 && !inside(grown, limitOf(e, index, vp.width, vp.height, false), 0.5))
                  continue
              }
              if (f.kind === 'overlaps-text') {
                const clear = await detect(
                  t2,
                  Math.max(3, Math.round(CLEAR * Math.min(vp.width, vp.height))),
                )
                if (clear.some((c) => keyOf(c) === key)) continue
              }
              accepted = { c, t2 }
              break
            }
          }
          if (!accepted) {
            skip.add(key)
            if (f.kind !== 'overlaps-text') blocked.add(f.id)
            unfixed.push({
              template: id,
              category: current.category,
              page: pageIndex + 1,
              id: f.id,
              with: f.with,
              kind: f.kind,
              detail: f.detail,
              text: f.text,
            })
            continue
          }
          // only what changes
          for (const [who, all] of Object.entries(accepted.c.updates)) {
            const keys = Object.fromEntries(
              Object.entries(all).filter(([k, v]) => index.get(who).el[k] !== v),
            )
            accepted.c.updates[who] = keys
          }
          for (const [who, keys] of Object.entries(accepted.c.updates)) {
            touched.add(who)
            for (const [k, v] of Object.entries(keys))
              done.push({ page: pageIndex + 1, id: who, key: k, from: index.get(who).el[k], to: v })
          }
          fixedLog.push({
            template: id,
            category: current.category,
            page: pageIndex + 1,
            finding: { kind: f.kind, id: f.id, with: f.with, detail: f.detail },
            how: accepted.c.how,
            changes: Object.entries(accepted.c.updates).map(([who, keys]) => ({
              id: who,
              ...Object.fromEntries(
                Object.entries(keys).map(([k, v]) => [k, [index.get(who).el[k], v]]),
              ),
            })),
          })
          current = accepted.t2
        }
        if (touched.size)
          pagesList.push({
            template: id,
            page: pageIndex + 1,
            ids: [...touched],
            title: `${id.replace(/-g\d+$/, '')} p${pageIndex + 1}`,
          })
      }
      // the file: only the scalars that differ, every other byte as it was
      if (done.length && write) {
        const file = join(TEMPLATES_ROOT, 'templates', `${id}.json`)
        let text = readFileSync(file, 'utf8')
        const edits = []
        const added = []
        const seen = new Set()
        for (const d of done.reverse()) {
          const k = `${d.page}|${d.id}|${d.key}`
          if (seen.has(k)) continue
          seen.add(k)
          const entry = indexPage(current.pages[d.page - 1]).get(d.id)
          const place = {
            path: ['pages', d.page - 1, ...entry.path, d.key],
            value: entry.el[d.key],
          }
          // a key the element does not have yet goes in after the text's own style keys
          if (d.from === undefined) added.push(place)
          else edits.push(place)
        }
        text = setScalarsAt(text, edits)
        for (const { path, value } of added)
          text = setAt(text, path, value, ['autoHeight', 'color'])
        filesToWrite.push(id)
        writeFileSync(file, text)
      }
    }
  },
  { deviceScaleFactor: 1 },
)

writeFileSync(join(out, 'fixed.json'), JSON.stringify(fixedLog, null, 1))
writeFileSync(join(out, 'unfixed.json'), JSON.stringify(unfixed, null, 1))
writeFileSync(join(out, 'pages.json'), JSON.stringify(pagesList, null, 1))
const howCount = {}
for (const f of fixedLog) howCount[f.how] = (howCount[f.how] ?? 0) + 1
console.log(
  `${rows.length} findings in ${byTemplate.size} templates: ${fixedLog.length} fixed ${JSON.stringify(howCount)}, ${unfixed.length} left (unfixed.json); ${write ? `wrote ${filesToWrite.length} files` : 'nothing written'}`,
)
