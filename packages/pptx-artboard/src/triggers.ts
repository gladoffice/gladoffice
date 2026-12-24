// SPDX-License-Identifier: Apache-2.0
// The sequences of effects a click on an object starts (docs/spec/pptx-mapping.md, Animations,
// Triggers). The engine reads and writes the main sequence only: one is read as if it were the
// main one, and written at the end of the main one, then moved out of it.
import type { Slide } from '@gladoffice/pptx-engine'
import { span, type Span } from './media-timing'

interface TriggerSequence {
  start: number
  end: number
  xml: string
  /** the shape whose click starts it, or null when it starts otherwise */
  spid: number | null
  /** only a clip's own click to play, which the clip's player does */
  own: boolean
}

/** the slide's interactive sequences (`body`: normalizedTimingXml's) */
export function triggerSequences(body: string): TriggerSequence[] {
  return [...body.matchAll(/<p:seq\b(?:(?!<\/p:seq>).)*<\/p:seq>/gs)].flatMap((m) => {
    const [xml] = m
    if (!/^<p:seq\b[^>]*>\s*<p:cTn\b[^>]*\bnodeType="interactiveSeq"/.test(xml)) return []
    const start = span(xml, 'p:stCondLst')
    const conds = [
      ...(start ? xml.slice(start.openEnd, start.close) : '').matchAll(
        /<p:cond\b([^>]*)>(?:\s*<p:tgtEl>\s*<p:spTgt\b[^>]*\bspid="(\d+)")?/g,
      ),
    ]
    const clicked = conds.length === 1 && /\bevt="onClick"/.test(conds[0]![1]!) && conds[0]![2]
    const targets = new Set([...xml.matchAll(/<p:spTgt\b[^>]*\bspid="(\d+)"/g)].map((t) => t[1]))
    const kinds = presets(xml)
    return [
      {
        start: m.index,
        end: m.index + xml.length,
        xml,
        spid: clicked ? Number(clicked) : null,
        own: targets.size === 1 && !!kinds.length && kinds.every((kind) => kind === 'mediacall'),
      },
    ]
  })
}

/** the preset class of each effect of a sequence */
export const presets = (xml: string): string[] =>
  [...xml.matchAll(/<p:cTn\b[^>]*\bpresetClass="(\w+)"/g)].map((m) => m[1]!)

/** a slide with this sequence as its main one, for the engine's readers */
export const asMain = (slide: Slide, { xml }: TriggerSequence): Slide => ({
  ...slide,
  bodySuffix: `<p:timing>${xml.replace('nodeType="interactiveSeq"', 'nodeType="mainSeq"')}</p:timing>`,
})

/** the body without these sequences, and without a timing that then holds nothing */
export function withoutSequences(body: string, sequences: TriggerSequence[]): string {
  let out = body
  for (const { start, end } of [...sequences].reverse()) out = out.slice(0, start) + out.slice(end)
  const timing = span(out, 'p:timing')
  const empty = timing && !out.slice(timing.start, timing.end).includes('<p:spTgt')
  return empty ? out.slice(0, timing.start) + out.slice(timing.end) : out
}

/** the direct `p:par` children of the list at `list` */
function groupsOf(body: string, list: Span): Span[] {
  const out: Span[] = []
  for (let at = list.openEnd; at < list.close;) {
    const next = span(body, 'p:par', at)
    if (!next || next.start >= list.close) break
    out.push(next)
    at = next.end
  }
  return out
}

/**
 * Moves the last click groups of the main sequence into a sequence for each object of
 * `triggers`, in order (`groups`: how many are its own).
 */
export function splitTriggers(body: string, triggers: { spid: number; groups: number }[]): string {
  const at = body.search(/<p:cTn\b[^>]*\bnodeType="mainSeq"/)
  const list = at < 0 ? null : span(body, 'p:childTnLst', at)
  if (!list) return body
  const all = groupsOf(body, list)
  const moved = triggers.reduce((n, t) => n + t.groups, 0)
  const first = all.length - moved
  let id = Math.max(...[...body.matchAll(/<p:cTn\b[^>]*?\bid="(\d+)"/g)].map((m) => Number(m[1])))
  let next = first
  const sequences = triggers.map(({ spid, groups }) => {
    const click = `<p:cond evt="onClick" delay="0"><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl></p:cond>`
    const own = all.slice(next, (next += groups)).map((g) => body.slice(g.start, g.end))
    // the click that starts the sequence plays its first group
    own[0] = own[0]!.replace('<p:cond delay="indefinite"/>', '<p:cond delay="0"/>')
    return (
      '<p:seq concurrent="1" nextAc="seek">' +
      `<p:cTn id="${++id}" restart="whenNotActive" fill="hold" evtFilter="cancelBubble" nodeType="interactiveSeq">` +
      `<p:stCondLst>${click}</p:stCondLst>` +
      '<p:endSync evt="end" delay="0"><p:rtn val="all"/></p:endSync>' +
      `<p:childTnLst>${own.join('')}</p:childTnLst></p:cTn>` +
      `<p:nextCondLst>${click}</p:nextCondLst></p:seq>`
    )
  })
  const main = {
    start: body.lastIndexOf('<p:seq', at),
    end: body.indexOf('</p:seq>', list.close) + 8,
  }
  // a main sequence with nothing left goes: an empty list is no valid one
  const kept = first
    ? body.slice(main.start, all[first]!.start) + body.slice(list.close, main.end)
    : ''
  return body.slice(0, main.start) + kept + sequences.join('') + body.slice(main.end)
}
