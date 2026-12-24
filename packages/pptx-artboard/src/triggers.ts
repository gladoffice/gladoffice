// SPDX-License-Identifier: Apache-2.0
// The sequences of effects a click on an object starts (docs/spec/pptx-mapping.md, Animations,
// Triggers). The engine reads and writes the main sequence only: one is read as if it were the
// main one, and written at the end of the main one, then moved out of it.
import type { Slide } from '@gladoffice/pptx-engine'
import { normalizedTimingXml, slideTiming, span, type Span } from './media-timing'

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
  // the slide's own timing: PowerPoint 2010 writes a second one for older versions
  const timing = slideTiming(body)
  if (!timing) return []
  return [
    ...body.slice(timing.start, timing.end).matchAll(/<p:seq\b(?:(?!<\/p:seq>).)*<\/p:seq>/gs),
  ].flatMap((m) => {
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
    const at = timing.start + m.index
    return [
      {
        start: at,
        end: at + xml.length,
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

/** whether an effect of a sequence plays more than once or back again, which the model cannot say */
export const repeats = (xml: string): boolean =>
  /<p:cTn\b(?=[^>]*\bpresetClass=)[^>]*\b(?:repeatCount="|repeatDur="|autoRev="(?:1|true)")/.test(
    xml,
  )

/** a slide with this sequence as its main one, for the engine's readers */
export const asMain = (slide: Slide, { xml }: TriggerSequence): Slide => ({
  ...slide,
  bodySuffix: `<p:timing>${xml.replace('nodeType="interactiveSeq"', 'nodeType="mainSeq"')}</p:timing>`,
})

/** the body with each of these sequences as `write` has it */
function rewritten(
  body: string,
  sequences: TriggerSequence[],
  write: (xml: string) => string,
): string {
  let out = body
  for (const { start, end, xml } of [...sequences].reverse())
    out = out.slice(0, start) + write(xml) + out.slice(end)
  return out
}

export const withoutSequences = (body: string, sequences: TriggerSequence[]): string =>
  rewritten(body, sequences, () => '')

/**
 * The shapes `was` are written again as `now`: the sequences they start or play in go on with
 * it. Called before they are deleted, which takes their sequences along.
 */
export function followShape(slide: Slide, was: readonly unknown[] = [], now?: number): void {
  if (now === undefined || !slide.bodySuffix.includes('interactiveSeq')) return
  const body = normalizedTimingXml(slide.bodySuffix)
  const followed = rewritten(
    body,
    triggerSequences(body).filter((s) => !s.own),
    (xml) =>
      xml.replace(/\bspid="(\d+)"/g, (id, n) => (was.includes(Number(n)) ? `spid="${now}"` : id)),
  )
  if (followed === body) return
  slide.bodySuffix = followed
  slide.structureDirty = true
}

/**
 * The body once its timing is written: none that holds nothing, and one version of it where the
 * file had two (`mc:AlternateContent`) and nothing left in it needs a newer PowerPoint.
 */
export function settledTiming(body: string): string {
  const timing = slideTiming(body)
  if (!timing) return body
  const versions = [
    ...body.matchAll(
      /<mc:AlternateContent\b(?:(?!<\/mc:AlternateContent>).)*<\/mc:AlternateContent>/gs,
    ),
  ]
    .map((m) => ({ start: m.index, end: m.index + m[0].length }))
    .find((v) => v.start < timing.start && v.end > timing.end)
  const xml = body.slice(timing.start, timing.end)
  // the first version is gone with its last effect: the one for older versions goes too
  const stale = versions && body.slice(versions.start, timing.start).includes('<mc:Fallback')
  const kept = !stale && xml.includes('<p:spTgt') ? xml : ''
  if (versions && /[<\s](?!(?:p|a|r|xmlns):)\w+:/.test(kept)) return body
  const { start, end } = versions ?? timing
  return body.slice(0, start) + kept + body.slice(end)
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
