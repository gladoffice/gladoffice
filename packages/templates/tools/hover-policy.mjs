#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Moves the catalogue's hovers off the pointer's way (docs/spec/motion.md, 9.31;
 * AUTHORING.md, Animations): a hover that moves its element (a lift, a tilt) stays only on
 * a large card (a group, both sides at least 200 px), capped at 6 px or 4°; elsewhere it
 * becomes a state that does not move:
 *
 * - a link, nav item or button: a nav link with a nav state keeps that alone, other nav
 *   links and text links `hover-underline`, buttons and other links `hover-fill`;
 * - a picture: `hover-zoom` inside its frame;
 * - a group or shape: the shadow alone (`hover-lift`, `distance` 0);
 * - a text: nothing (its colour is its state).
 *
 *   node tools/hover-policy.mjs [<slug>…] [--write]
 *
 * Without slugs: every template. Without --write: counts only. Safe to run again.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readRaw } from './nav-states.mjs'
import { LIFT_MAX, TILT_MAX, largeCard, movingHover } from '../scripts/validate-rules.mjs'

const ROOT = join(import.meta.dirname, '..', 'templates')

/** the element is a link, a nav item or a button */
const linkLike = (el) => (el.link && el.type !== 'group') || el.role === 'nav' || el.role === 'cta'

/** the hover that replaces a moving one on `el`, or null to drop it */
function stillHover(el) {
  if (linkLike(el)) {
    if (el.type === 'text' && el.navState) return null
    if (el.type === 'text' && el.role !== 'cta') return { effect: 'hover-underline' }
    return { effect: 'hover-fill' }
  }
  if (el.type === 'image') return { effect: 'hover-zoom' }
  if (el.type === 'group' || el.type === 'shape')
    return { effect: 'hover-lift', params: { distance: 0 } }
  return null
}

/**
 * Applies the policy to `t`, deciding on it and writing the same edits to `out` (the
 * template parsed keeping its number literals, `readRaw`); returns what changed, as
 * `kind: from → to` keys with counts.
 */
export function applyHoverPolicy(t, out = t) {
  const changes = {}
  const note = (el, from, to) => {
    const kind = linkLike(el)
      ? el.role === 'nav'
        ? 'nav'
        : el.role === 'cta'
          ? 'button'
          : 'link'
      : largeCard(el)
        ? 'large card'
        : el.type === 'group'
          ? `${el.role === 'item' ? 'card' : 'group'} (small)`
          : el.type === 'image'
            ? 'picture'
            : el.type
    const key = `${kind}: ${from} → ${to}`
    changes[key] = (changes[key] ?? 0) + 1
  }
  /** the element's steps: `animation`, then `animations` by index */
  const stepsOf = (el) => [
    ...(el.animation ? [['animation', el.animation]] : []),
    ...(Array.isArray(el.animations) ? el.animations.map((a, i) => [i, a]) : []),
  ]
  const fix = (el, o) => {
    const steps = stepsOf(el)
    const raw = new Map(stepsOf(o))
    /** the same edit on the step and its copy in `out` */
    const edit = (where, fn) => {
      fn(steps.find(([w]) => w === where)[1])
      if (o !== el) fn(raw.get(where))
    }
    const drop = new Set()
    for (const [where, a] of steps) {
      if (!movingHover(a)) continue
      if (largeCard(el) && !linkLike(el)) {
        // a large card keeps a lift or a tilt, capped
        if (a.effect === 'hover-lift' && a.params?.distance > LIFT_MAX) {
          note(el, 'hover-lift', `hover-lift ${LIFT_MAX} px`)
          edit(where, (b) => (b.params.distance = LIFT_MAX))
        } else if (a.effect === 'hover-tilt' && (a.params?.angle ?? TILT_MAX) > TILT_MAX) {
          note(el, 'hover-tilt', `hover-tilt ${TILT_MAX}°`)
          edit(where, (b) => (b.params.angle = TILT_MAX))
        } else if (a.effect !== 'hover-lift' && a.effect !== 'hover-tilt') {
          note(el, a.effect, 'hover-lift')
          edit(where, (b) => {
            b.effect = 'hover-lift'
            delete b.params
          })
        }
        continue
      }
      const to = stillHover(el)
      const others = steps.filter(([w]) => w !== where && !drop.has(w)).map(([, b]) => b)
      // the state it would take is there already: the moving one goes
      if (!to || others.some((b) => b?.trigger === 'hover' && b.effect === to.effect)) {
        note(el, a.effect, 'none')
        drop.add(where)
        continue
      }
      note(el, a.effect, to.params ? `${to.effect} (shadow)` : to.effect)
      edit(where, (b) => {
        b.effect = to.effect
        if (to.params) b.params = { ...to.params }
        else delete b.params
      })
    }
    if (drop.size)
      for (const x of o === el ? [el] : [el, o]) {
        const rest = (x.animations ?? []).filter((_, i) => !drop.has(i))
        if (drop.has('animation')) {
          // the first effect goes: the next one takes its place
          delete x.animation
          if (rest.length) x.animation = rest.shift()
        }
        if (rest.length) x.animations = rest
        else delete x.animations
      }
    if (el.type === 'group' && Array.isArray(el.children))
      el.children.forEach((c, i) => fix(c, o.children[i]))
  }
  ;(t.pages ?? []).forEach((p, i) =>
    (p.elements ?? []).forEach((el, j) => fix(el, out.pages[i].elements[j])),
  )
  return changes
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2)
  const write = args.includes('--write')
  const slugs = args.filter((a) => !a.startsWith('--'))
  const files = slugs.length
    ? slugs.map((s) => `${s.replace(/\.json$/, '')}.json`)
    : readdirSync(ROOT).filter((f) => f.endsWith('.json'))
  const totals = {}
  const changed = []
  for (const f of files) {
    const path = join(ROOT, f)
    const raw = readFileSync(path, 'utf8')
    if (!raw.includes('"hover"')) continue
    const t = JSON.parse(raw)
    const out = readRaw(raw)
    const c = applyHoverPolicy(t, out)
    if (!Object.keys(c).length) continue
    changed.push(f)
    for (const [k, n] of Object.entries(c)) totals[k] = (totals[k] ?? 0) + n
    // the file's own indent
    const indent = /\n( +)"/.exec(raw)?.[1].length ?? 2
    if (write) writeFileSync(path, `${JSON.stringify(out, null, indent)}\n`)
  }
  console.log(`${changed.length} templates${write ? ' written' : ' would change'}`)
  for (const [k, n] of Object.entries(totals).sort((a, b) => b[1] - a[1]))
    console.log(String(n).padStart(6), k)
}
