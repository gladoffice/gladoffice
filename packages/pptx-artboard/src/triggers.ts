// SPDX-License-Identifier: Apache-2.0
// The sequences of effects a click on an object starts (docs/spec/pptx-mapping.md, Animations,
// Triggers). The engine reads and writes the main sequence only: one is read as if it were the
// main one, and written at the end of the main one, then moved out of it.
import { lcs } from '@gladoffice/platform/lcs'
import { pruneTimingForSpids, type Slide } from '@gladoffice/pptx-engine'
import { normalizedTimingXml, slideTiming, span, type Span } from './media-timing'

interface TriggerSequence {
  start: number
  end: number
  xml: string
  /** its time node's */
  id: number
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
        id: Number(/\bid="(\d+)"/.exec(xml)?.[1]),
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

/** a held sequence's shape ids by another name: the engine then neither cleans the sequence up
 * after a deletion nor takes it for one of its own, which it would write again or drop */
const HELD = '<p:spTgt held="'
/** no shape's id: an effect on a shape that is gone has it until it goes too */
const GONE = 2 ** 32 - 1

const paragraphs = (xml: string) => xml.split(/<a:p[\s/>]/).slice(1)

/** How many paragraphs with words the shape `spid`, whose XML is `xml`, has that no effect names;
 * 0 when it does not build by paragraph. One `animated` in the model and by nothing here lost its
 * effects with its paragraphs, in an earlier save. */
export function unplayedParagraphs(
  { bodySuffix }: Slide,
  spid: number,
  xml: string,
  animated: boolean,
): number {
  const target = new RegExp(
    `<p:spTgt (?:spid|held)="${spid}"\\s*>\\s*<p:txEl>\\s*<p:pRg st="(\\d+)" end="(\\d+)"`,
    'g',
  )
  const played = [...bodySuffix.matchAll(target)].map((m) => [Number(m[1]), Number(m[2])] as const)
  const lost = animated && !bodySuffix.includes(`<p:spTgt spid="${spid}"`)
  if (!played.length && !lost) return 0
  return paragraphs(xml).filter(
    (p, i) => /<a:t>[^<]/.test(p) && !played.some(([st, end]) => st <= i && i <= end),
  ).length
}

const letterPairs = (words: string) =>
  new Set(Array.from(words, (_, i) => words.slice(i, i + 2)).filter((pair) => pair.length > 1))
/** how much of two paragraphs is the same, 0 to 1, by their pairs of letters */
function likeness(a: string, b: string): number {
  const [x, y] = [letterPairs(a), letterPairs(b)]
  return (2 * [...x].filter((pair) => y.has(pair)).length) / (x.size + y.size || 1)
}

/** Which paragraph of `now` each one of `was` is: the one with its words, also moved, else one
 * mostly like it, else the one typed in its place; none when it is gone. `sure`: not when some are
 * gone and others typed anew, which only their places tell apart. */
function paragraphsNow(was: string, now: string): { to: (number | undefined)[]; sure: boolean } {
  const [before, after] = [was, now].map((xml) =>
    paragraphs(xml).map((p) => [...p.matchAll(/<a:t>([^<]*)/g)].map((m) => m[1]).join('')),
  ) as [string[], string[]]
  const to = before.map((): number | undefined => undefined)
  const free = new Set(after.keys())
  const pair = (i: number, j: number | undefined) => {
    if (j !== undefined && free.delete(j)) to[i] = j
  }
  for (const [i, j] of lcs(before, after)) pair(i, j)
  for (const [i, words] of before.entries())
    if (words && to[i] === undefined)
      pair(
        i,
        [...free].find((j) => after[j] === words),
      )
  const open = () => before.flatMap((words, i) => (words && to[i] === undefined ? [i] : []))
  const typed = () => [...free].filter((j) => after[j])
  const alike = open()
    .flatMap((i) => typed().map((j) => ({ i, j, by: likeness(before[i]!, after[j]!) })))
    .filter(({ by }) => by >= 0.5)
    .sort((a, b) => b.by - a.by)
  for (const { i, j } of alike) if (to[i] === undefined) pair(i, j)
  const sure = !typed().length || typed().length >= open().length
  let last = -1
  for (const i of before.keys()) {
    // its neighbours may have changed places around it
    if (to[i] === undefined) pair(i, free.has(last + 1) ? last + 1 : i)
    last = to[i] ?? last
  }
  return { to, sure }
}

/** The effects on paragraphs of shape `spid`, from `was` to `now`, go with their paragraphs.
 * Returns whether it is sure which those are. */
export function moveParagraphEffects(
  slide: Slide,
  spid: number,
  [was, now]: [string, string],
): boolean {
  const { to, sure } = paragraphsNow(was, now)
  const own = `(<p:spTgt (?:spid|held)=")${spid}"`
  const target = new RegExp(`${own}(\\s*>\\s*<p:txEl>\\s*<p:pRg )st="(\\d+)" end="(\\d+)"`, 'g')
  const builds = slide.bodySuffix.search(target) >= 0
  const body = slide.bodySuffix.replace(/<p:timing>.*?<\/p:timing>/gs, (timing) => {
    const marked = timing.replace(target, (_, head: string, rest: string, st, end) => {
      const there = to.slice(Number(st), Number(end) + 1).filter((at) => at !== undefined)
      return there.length
        ? `${head}${spid}"${rest}st="${Math.min(...there)}" end="${Math.max(...there)}"`
        : `${head}${GONE}"${rest}st="${st}" end="${end}"`
    })
    if (marked === timing) return timing
    // an effect goes whole, with what it does to the shape around its paragraph (dim after)
    const bodySuffix = marked
      .split(/(?=<p:cTn\b[^>]*\bpresetClass=|<p:(?:next|prev)CondLst\b|<p:seq\b)/)
      .map((effect) =>
        effect.includes(`="${GONE}"`)
          ? effect.replace(new RegExp(own, 'g'), (_, head) => `${head}${GONE}"`)
          : effect,
      )
      .join('')
    const one = { ...slide, bodySuffix }
    pruneTimingForSpids(one, new Set([GONE]))
    // with the last effect of its group, a build entry goes too
    const keys = (xml: string) => new Set(effectKeys(xml.replaceAll(HELD, '<p:spTgt spid="')))
    const [before, left] = [keys(timing), keys(one.bodySuffix)]
    return withoutBuilds(one.bodySuffix, (key) => before.has(key) && !left.has(key))
  })
  if (body !== slide.bodySuffix) slide.bodySuffix = settledTiming(body, 'mainSeq')
  return sure || !builds
}

/** the slide's sequences that are not held: those of the model */
const notHeld = (body: string) => triggerSequences(body).filter((s) => !s.xml.includes(HELD))
export const withoutTriggers = (body: string) => rewritten(body, notHeld(body), () => '')
export const triggerIds = (slide: Slide) =>
  notHeld(normalizedTimingXml(slide.bodySuffix)).map((s) => s.id)

/** the sequences but for the model's (`ours`: their ids) */
const keptIn = (body: string, ours: readonly number[]) =>
  triggerSequences(body).filter((s) => !ours.includes(s.id))
/** how many effects those have, but for a clip's own click to play */
const effectsIn = (body: string, ours: readonly number[]) =>
  keptIn(body, ours).flatMap((s) => (s.own ? [] : presets(s.xml))).length

/** Until `releaseSequences`, nothing written or deleted changes the kept sequences. */
export function holdSequences(slide: Slide, ours: readonly number[]): void {
  const body = normalizedTimingXml(slide.bodySuffix)
  const held = rewritten(body, keptIn(body, ours), (xml) =>
    xml.replace(/<p:spTgt\s+spid="/g, () => HELD),
  )
  if (held !== body) slide.bodySuffix = held
}

const BUILDS = /<p:(bldP|bldGraphic)\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/p:\1>)/g
/** the shape and the group a build entry or an effect names, as one key */
const buildKey = (xml: string, spid = /\bspid="(\d+)"/.exec(xml)?.[1]) =>
  `${spid} ${/\bgrpId="(\d+)"/.exec(xml)?.[1]}`

/** the keys of the effects in `xml` */
const effectKeys = (xml: string) =>
  xml
    .split(/(?=<p:cTn\b[^>]*\bpresetClass=)/)
    .slice(1)
    .map((effect) => buildKey(effect))

const withoutBuilds = (xml: string, gone: (key: string) => boolean) =>
  xml
    .replace(BUILDS, (entry) => (gone(buildKey(entry)) ? '' : entry))
    .replace(/<p:bldLst>\s*<\/p:bldLst>/, '')

/** `body` with the build entries its kept sequences had in `was`, for the effects still there: a
 * timing written again has only those of the model's effects, one not written again has all */
function withBuilds(
  body: string,
  was: { body: string; ours: readonly number[] },
  ours: readonly number[],
  shapesOf: (spid: number) => readonly number[],
): string {
  const before = was.body
  const timing = slideTiming(body)
  const old = slideTiming(before)
  if (!timing || !old) return body
  const there = new Set(effectKeys(body))
  const gone = new Set(
    keptIn(before, was.ours).flatMap((s) => effectKeys(s.xml).filter((key) => !there.has(key))),
  )
  const xml = withoutBuilds(body.slice(timing.start, timing.end), (key) => gone.has(key))
  const played = new Set(keptIn(body, ours).flatMap((s) => effectKeys(s.xml)))
  for (const [entry] of xml.matchAll(BUILDS)) played.delete(buildKey(entry))
  const missing = [...before.slice(old.start, old.end).matchAll(BUILDS)].flatMap(([entry]) => {
    const spid = String(shapesOf(Number(/\bspid="(\d+)"/.exec(entry)?.[1]))[0])
    return played.delete(buildKey(entry, spid))
      ? entry.replace(/\bspid="\d+"/, () => `spid="${spid}"`)
      : []
  })
  const added = !missing.length
    ? xml
    : xml.includes('</p:bldLst>')
      ? xml.replace('</p:bldLst>', (end) => missing.join('') + end)
      : xml.replace('</p:tnLst>', (end) => `${end}<p:bldLst>${missing.join('')}</p:bldLst>`)
  return body.slice(0, timing.start) + added + body.slice(timing.end)
}

/**
 * The held sequences go on with the shapes their elements are now (`shapesOf` a shape id: none
 * when it is gone), without the effects on shapes that are gone. `was`: the body before, with
 * the model's sequences then. Returns whether a kept effect is not there as it was.
 */
export function releaseSequences(
  slide: Slide,
  was: { body: string; ours: readonly number[] },
  shapesOf: (spid: number) => readonly number[],
): boolean {
  if (!(was.body + slide.bodySuffix).includes('interactiveSeq')) return false
  const ours = triggerIds(slide)
  const before = normalizedTimingXml(was.body)
  let split = false
  slide.bodySuffix = slide.bodySuffix.replace(/<p:spTgt held="(\d+)/g, (_, spid) => {
    const shapes = shapesOf(Number(spid))
    split ||= shapes.length > 1
    return `<p:spTgt spid="${shapes[0] ?? GONE}`
  })
  pruneTimingForSpids(slide, new Set([GONE]))
  const same = slide.bodySuffix === before
  slide.bodySuffix = same
    ? was.body
    : withBuilds(settledTiming(slide.bodySuffix), { ...was, body: before }, ours, shapesOf)
  slide.structureDirty = true
  return !same && (split || effectsIn(slide.bodySuffix, ours) < effectsIn(before, was.ours))
}

/**
 * The body once its timing is written: no sequence (of the kind `node`) and no timing that holds
 * nothing, and one version of it where the file had two (`mc:AlternateContent`) and nothing left
 * in it needs a newer PowerPoint.
 */
function settledTiming(body: string, node = 'Seq'): string {
  const timing = slideTiming(body)
  if (!timing) return body
  const versions = [
    ...body.matchAll(
      /<mc:AlternateContent\b(?:(?!<\/mc:AlternateContent>).)*<\/mc:AlternateContent>/gs,
    ),
  ]
    .map((m) => ({ start: m.index, end: m.index + m[0].length }))
    .find((v) => v.start < timing.start && v.end > timing.end)
  // the engine leaves a sequence whose last effect it took: an empty list is no valid one
  const xml = body
    .slice(timing.start, timing.end)
    .replace(/<p:seq\b(?:(?!<\/p:seq>).)*<\/p:seq>/gs, (seq) =>
      seq.includes(`${node}"`) && /<p:childTnLst(?:>\s*<\/p:childTnLst|\/)>/.test(seq) ? '' : seq,
    )
  // the first version is gone with its last effect: the one for older versions goes too
  const stale = versions && body.slice(versions.start, timing.start).includes('<mc:Fallback')
  const kept = !stale && /<p:(?:sp|sld|snd)Tgt\b/.test(xml) ? xml : ''
  const newer = /[<\s](?!(?:p|a|r|xmlns):)\w+:/.test(kept)
  const { start, end } = (!newer && versions) || timing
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
