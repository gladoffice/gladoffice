// SPDX-License-Identifier: Apache-2.0
// Text played letter by letter in a Remotion project (docs/spec/video.md, 13): a `<span>` a
// letter, split as the player splits it, each with its own style on the scene's frame.
import type { MotionFrame } from '../../animation/frame'
import { artboardPieces, type SegmentPlan } from '../../animation/pieces'
import { animatedSegments, segmentText } from '../../animation/segment'
import type { Step, Timeline } from '../../animation/timeline'
import { seriesExpr, simpleOf, simpleStyle } from './motion'

const FIELDS = new Set(
  ['o', 'opacity', 'x', 'y', 'xp', 'yp', 'scale', 'rotate', 'wh'].concat('fs', 'fw', 'ul', 'fc'),
)

const plain = ({ seg }: Step): boolean =>
  !!seg?.kf &&
  (seg.by === 'grapheme' || seg.by === 'word') &&
  !(seg.c || seg.o || seg.per || seg.caret || seg.dot || seg.sw || seg.co) &&
  seg.kf.every((f) => Object.keys(f).every((k) => FIELDS.has(k)))

/** how a text is split: by letter or word, and whether its letters stay in their line */
type Split = Pick<SegmentPlan, 'by' | 'i'>

/**
 * The texts (`id`, `id#n`) whose letters or words an export can write, all their effects by
 * letters being plain ones that split it alike
 */
export function letteredTexts(timeline: Timeline): Map<string, Split> {
  const out = new Map<string, Split>()
  const steps = [...timeline.auto, ...timeline.clicks.flat(), ...(timeline.loops ?? [])]
  const lost = new Set<string>()
  for (const s of steps) {
    if (!s.seg) continue
    const key = s.paragraph === undefined ? s.id : `${s.id}#${s.paragraph}`
    const { by, i } = s.seg
    const was = out.get(key) ?? { by, i }
    if (plain(s) && was.by === by) out.set(key, { by, i: was.i && i })
    else lost.add(key)
  }
  for (const key of lost) out.delete(key)
  return out
}

/** whether two neighbours are parts of one word, whose style changes inside it */
function sameWord(a: Element, b: Element): boolean {
  const block = (n: Element) => n.closest('[data-para-index]')
  if (block(a) !== block(b)) return false
  const range = document.createRange()
  range.setStartBefore(a)
  range.setEndAfter(b)
  return animatedSegments(range.toString(), 'word').length === 1
}

/** splits `texts` in the markup; each letter or word names itself in `data-letter` */
export function splitLetters(root: DocumentFragment, texts: Map<string, Split>): void {
  const pieces = artboardPieces({ css: () => ({}), paused: () => true }, null, segmentText)
  const all = Array.from(root.querySelectorAll<HTMLElement>('[data-el-id]'))
  for (const [key, split] of texts) {
    const [id, para] = key.split('#')
    const own = all.find((n) => n.getAttribute('data-el-id') === id)
    const el =
      para === undefined
        ? own
        : own?.querySelector<HTMLElement>(`[data-para-index="${Number(para)}"]`)
    if (!el) continue
    const before = new Set(el.querySelectorAll('span'))
    pieces.mount(el, { duration: 1, seg: split }, 0)
    let k = -1
    let last: Element | undefined
    for (const n of el.querySelectorAll('span')) {
      if (before.has(n) || n.childElementCount) continue
      // a space that begins a run goes with the letter before it
      const more = split.by === 'word' && last && sameWord(last, n)
      if (/\S/.test(n.textContent ?? '') && !more) k += 1
      if (k >= 0) n.setAttribute('data-letter', `${key}~${k}`)
      last = n
    }
  }
}

/** expressions, one a frame, as one: each from the frame it starts at */
function inTurn(list: string[]): string {
  const from = list.flatMap((e, f) => (f && e !== list[f - 1] ? [f] : []))
  return from.map((f) => `frame < ${f} ? ${list[f - 1]} : `).join('') + list.at(-1)
}

/** one letter's style: what its frames change */
function letterStyle(list: MotionFrame[]): Record<string, string> {
  const out = simpleStyle(list.map((f) => simpleOf({ ...f, visible: true, base: 1 }, 1)))
  const has = (k: keyof MotionFrame) => list.some((f) => f[k] !== undefined)
  if (has('fs')) out.fontSize = `\`\${${seriesExpr(list.map((f) => f.fs ?? 1))}}em\``
  if (has('fw'))
    out.fontWeight = inTurn(list.map(({ fw = 0 }) => (fw ? (fw > 0 ? '700' : '400') : "'inherit'")))
  if (has('ul'))
    out.textDecorationLine = inTurn(list.map(({ ul }) => (ul ? "'underline'" : "'none'")))
  if (has('fc')) {
    let last = list.find((f) => f.fc)!.fc!
    const held = list.map((f) => (last = f.fc ?? last))
    const c = [0, 1, 2, 3].map((i) => `\${${seriesExpr(held.map((v) => v[i]!))}}`)
    out.color = inTurn(list.map((f) => (f.fc ? `\`rgba(${c.join(', ')})\`` : "'inherit'")))
  }
  return out
}

/** the style of each letter by its `data-letter`, from the letters of each frame */
export function letterStyles(
  letters: Map<string, MotionFrame[][]>,
): Map<string, Record<string, string>> {
  const out = new Map<string, Record<string, string>>()
  for (const [key, list] of letters) {
    const n = Math.max(...list.map((l) => l.length))
    for (let k = 0; k < n; k++) out.set(`${key}~${k}`, letterStyle(list.map((l) => l[k] ?? {})))
  }
  return out
}
