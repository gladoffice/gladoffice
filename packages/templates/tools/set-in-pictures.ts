// SPDX-License-Identifier: MIT
// Set-in pictures in website templates converted before the converter's rule
// (docs/spec/auto-layout.md, Converter: set-in pictures): a section's ground picture set in
// from the section's edges that keeps less than half of its proportional height at 672 or
// 390 px gets the converter's tablet override (in flow; covering the section only where it
// would have no area), and the shapes drawn as layers of it theirs. Every other byte of a template stays.
// usage: bun tools/set-in-pictures.ts [--write] [ids...]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setOverride } from '@gladoffice/artboard/layout/breakpoints'
import { setInOverride, setInPicture } from '@gladoffice/artboard/layout/convert'
import { estimateTextHeight } from '@gladoffice/artboard/layout/cut'
import { resolveLayout, type Resolved } from '@gladoffice/artboard/layout/resolve'
import type { CanvasElement, GroupElement, Template } from '@gladoffice/artboard/types'
import { setAt } from './lib/json-text-edit.mjs'

const DIR = join(import.meta.dir, '..', 'templates')
const WIDTHS = [672, 390]

type Path = (string | number)[]
interface Edit {
  path: Path
  el: CanvasElement
  patch: ReturnType<typeof setInOverride>
}

const box = (r: Resolved) => ({ x: r.x, y: r.y, w: r.width, h: r.height })

/** the edits that place a template's squashed set-in pictures */
export function setInEdits(t: Template): { edits: Edit[]; found: string[] } {
  const edits: Edit[] = []
  const found: string[] = []
  t.pages.forEach((page, pi) => {
    if (!page.autoLayout) return
    const desk = resolveLayout(page, t.width, estimateTextHeight, { designWidth: t.width }).boxes
    let narrow: Map<string, Resolved>[] | undefined
    const visit = (els: CanvasElement[], path: Path) =>
      els.forEach((g, i) => {
        if (g.type !== 'group') return
        const here = [...path, i]
        if (g.autoLayout) section(g, here)
        visit(g.children, [...here, 'children'])
      })
    const section = (g: GroupElement, path: Path) => {
      const texts: Resolved[] = []
      const walk = (els: CanvasElement[]) => {
        for (const e of els) {
          const b = desk.get(e.id)
          if (e.type === 'text' && b && !b.hidden) texts.push(b)
          if (e.type === 'group') walk(e.children)
        }
      }
      walk(g.children)
      const own = desk.get(g.id)
      if (!own || own.hidden) return
      g.children.forEach((c, ci) => {
        const con = c.layout?.constraints
        if (
          c.type !== 'image' ||
          !c.layout?.absolute ||
          con?.h !== 'left-right' ||
          con.v !== 'top-bottom'
        )
          return
        if (
          c.responsive?.tablet?.layout?.absolute === false ||
          c.responsive?.phone?.layout?.absolute === false
        )
          return
        const pb = desk.get(c.id)
        if (!pb || pb.hidden || !(c.width > 0 && c.height > 0)) return
        narrow ??= WIDTHS.map(
          (w) => resolveLayout(page, w, estimateTextHeight, { designWidth: t.width }).boxes,
        )
        // squashed: under half its proportional height (or no area) at a narrow width
        const at = narrow.map((m) => m.get(c.id)).filter((b) => !!b && !b.hidden) as Resolved[]
        const collapsed = at.some((b) => b.width < 1 || b.height < 1)
        if (!collapsed && !at.some((b) => b.height < (0.5 * b.width * c.height) / c.width)) return
        const place = setInPicture(box(pb), box(own), texts.map(box))
        // covering puts the section's text on the picture: only where it would vanish
        if (!place || (place === 'cover' && !collapsed)) return
        found.push(`${page.id}/${c.id} ${place}`)
        const size = { w: g.width, h: g.height }
        edits.push({
          path: ['pages', pi, 'elements', ...path, 'children', ci],
          el: c,
          patch: setInOverride(place, size),
        })
        // its layers: shapes on its box
        g.children.forEach((s, si) => {
          if (s.type !== 'shape' || !s.layout?.absolute) return
          const same =
            Math.abs(s.x - c.x) <= 1 &&
            Math.abs(s.y - c.y) <= 1 &&
            Math.abs(s.width - c.width) <= 1 &&
            Math.abs(s.height - c.height) <= 1
          if (same)
            edits.push({
              path: ['pages', pi, 'elements', ...path, 'children', si],
              el: s,
              patch: setInOverride(place, size, true),
            })
        })
      })
    }
    visit(page.elements, [])
  })
  return { edits, found }
}

/** the template text with the edits applied */
export function applySetIn(text: string, edits: Edit[]): string {
  let out = text
  for (const e of edits)
    out = setAt(out, [...e.path, 'responsive'], setOverride(e.el, 'tablet', e.patch).responsive)
  return out
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const write = args.includes('--write')
  const ids = args.filter((a) => !a.startsWith('--'))
  const files = ids.length
    ? ids.map((id) => `${id}.json`)
    : readdirSync(DIR).filter((n) => n.startsWith('website-') && n.endsWith('.json'))
  let changed = 0
  for (const f of files) {
    const file = join(DIR, f)
    const text = readFileSync(file, 'utf8')
    const { edits, found } = setInEdits(JSON.parse(text) as Template)
    if (!edits.length) continue
    changed++
    console.log(`${write ? 'write' : 'preview'} ${f.slice(0, -5)}: ${found.join(', ')}`)
    if (write) writeFileSync(file, applySetIn(text, edits))
  }
  console.log(`${changed} template(s)`)
}
