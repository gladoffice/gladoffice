// SPDX-License-Identifier: Apache-2.0
/**
 * Chart builds: the chart's background, then each category or series, as steps of one build
 * (docs/spec/pptx-mapping.md, Animations). Upstream animates a chart as one object only, but it
 * knows shapes with one effect for each paragraph. So it is given a chart's steps as paragraphs
 * with numbers no text has, and what it writes is turned back.
 */
import * as animation from '../animation'
import type { SlideAnimation } from '../animation'
import type { Slide } from '../types'

declare module '../animation' {
  interface SlideAnimation {
    /** A step of a chart build, with the `index` of its category or series */
    chart?: ChartStep
  }
}
type ChartStep = {
  step: 'gridLegend' | 'category' | 'series' | 'ptInSeries' | 'ptInCategory'
  index?: number
  series?: number
  category?: number
}

const FIRST = 1_000_000

// A point needs both indices. Give each distinct target one paragraph number for this operation.
function toNumber(steps: ChartStep[], step: ChartStep): number {
  const target = chartTarget(step)
  const i = steps.findIndex((s) => chartTarget(s) === target)
  return FIRST + (i < 0 ? steps.push(step) - 1 : i)
}

const paragraphTarget = (n: number) => `<p:txEl><p:pRg st="${n}" end="${n}"/></p:txEl>`

/** -3 is the background, -4 every series (or category) of the step */
function chartTarget({ step, index, series, category }: ChartStep): string {
  const at =
    step === 'gridLegend'
      ? 'seriesIdx="-3" categoryIdx="-3"'
      : step === 'ptInSeries' || step === 'ptInCategory'
        ? `seriesIdx="${series}" categoryIdx="${category}"`
        : step === 'category'
          ? `seriesIdx="-4" categoryIdx="${index}"`
          : `seriesIdx="${index}" categoryIdx="-4"`
  return `<p:graphicEl><a:chart ${at} bldStep="${step}"/></p:graphicEl>`
}

const BUILD =
  /<p:bldGraphic\b[^>]*\bspid="(\d+)"[^>]*>\s*<p:bldSub>\s*<a:bldChart\b[\s\S]*?<\/p:bldGraphic>/g

function stepsAsParagraphs(xml: string, steps: ChartStep[]): string {
  return xml
    .replace(BUILD, '')
    .replace(
      /<p:graphicEl>\s*<a:chart\b[^>]*\bbldStep="(gridLegend|category|series|ptInSeries|ptInCategory)"[^>]*>\s*<\/p:graphicEl>/g,
      (target, step: ChartStep['step']) => {
        const at = (axis: string) =>
          Number(new RegExp(`\\b${axis}Idx="(\\d+)"`).exec(target)?.[1] ?? 0)
        const part =
          step === 'ptInSeries' || step === 'ptInCategory'
            ? { step, series: at('series'), category: at('category') }
            : step === 'gridLegend'
              ? { step }
              : { step, index: at(step) }
        return chartTarget(part) === target ? paragraphTarget(toNumber(steps, part)) : target
      },
    )
}

/** An effect's node with its build group, or the shape target it is followed by */
const EFFECT_OR_TARGET =
  /(<p:cTn\b(?=[^>]*\bpresetClass="(\w+)")[^>]*\bgrpId=")(\d+)("[^>]*>)|<p:spTgt spid="(\d+)"(?:\/>|>(?:<p:txEl><p:pRg st="(\d+)")?)/g

interface Effect {
  at: number
  cls: string
  grp: string
  spid?: string
  step?: ChartStep
}

function effectsOf(xml: string, steps: ChartStep[]): Effect[] {
  const effects: Effect[] = []
  for (const m of xml.matchAll(EFFECT_OR_TARGET)) {
    if (m[1]) effects.push({ at: m.index + m[1].length, cls: m[2]!, grp: m[3]! })
    const effect = effects.at(-1)
    if (m[1] || !effect || effect.spid) continue
    effect.spid = m[5]!
    effect.step = m[6] ? steps[Number(m[6]) - FIRST] : undefined
  }
  return effects
}

/**
 * Whether a step goes on with the build of the step before it. A build begins with its
 * background or, when the file animates none, with its first category or series; an exit build
 * after an entrance build is one of its own, and so are steps that start over.
 */
const continues = (effect: Effect, last: Effect | undefined): boolean =>
  !!last &&
  effect.cls === last.cls &&
  effect.step!.step !== 'gridLegend' &&
  (last.step!.step === 'gridLegend' ||
    (last.step!.step === effect.step!.step &&
      (effect.step!.series !== undefined || effect.step!.index! > last.step!.index!)))

/** `xml` with the steps upstream wrote as paragraphs, and one build entry for each build;
 *  `before`: the timing it comes from */
function paragraphsAsSteps(xml: string, before: string, steps: ChartStep[]): string {
  const effects = effectsOf(xml, steps)
  const entries: string[] = []
  const groups = new Map<Effect, number>()
  for (const spid of new Set(effects.filter((e) => e.step).map((e) => e.spid))) {
    const own = effects.filter((e) => e.spid === spid)
    let next = 0
    let last: Effect | undefined
    for (const effect of own) {
      const goesOn = effect.step && continues(effect, last)
      groups.set(effect, goesOn ? groups.get(last!)! : next++)
      if (effect.step) last = effect
      if (goesOn) continue
      const grp = `<p:bldGraphic spid="${spid}" grpId="${groups.get(effect)}">`
      if (!effect.step) entries.push(`${grp}<p:bldAsOne/></p:bldGraphic>`)
      else {
        const first = effect.step.step
        const by = own
          .slice(own.indexOf(effect) + 1)
          .find((e) => e.step && e.step.step !== 'gridLegend')?.step!.step
        const mode = first === 'gridLegend' ? by : first
        const kind =
          mode === 'ptInSeries'
            ? 'seriesEl'
            : mode === 'ptInCategory'
              ? 'categoryEl'
              : (mode ?? 'category')
        const bld = first === 'gridLegend' ? `bld="${kind}"` : `bld="${kind}" animBg="0"`
        entries.push(`${grp}<p:bldSub><a:bldChart ${bld}/></p:bldSub></p:bldGraphic>`)
      }
    }
  }
  let out = ''
  let from = 0
  for (const [effect, grp] of [...groups].sort(([a], [b]) => a.at - b.at)) {
    out += xml.slice(from, effect.at) + grp
    from = effect.at + effect.grp.length
  }
  out = (out + xml.slice(from)).replace(
    /<p:txEl><p:pRg st="(\d+)" end="\d+"\/><\/p:txEl>/g,
    (all, n) => {
      const step = steps[Number(n) - FIRST]
      return step ? chartTarget(step) : all
    },
  )
  const built = new Set([...groups.keys()].map((e) => e.spid))
  // a build only a trigger starts is in no effect list: its entries stay as they were
  const triggered = [...before.matchAll(BUILD)].filter(
    ([, spid]) =>
      !built.has(spid) && new RegExp(`<p:spTgt spid="${spid}">\\s*<p:graphicEl>`).test(out),
  )
  return withEntries(out, built, [...entries, ...triggered.map(([entry]) => entry)])
}

/** The build list with `entries` in place of those of the shapes `built` */
function withEntries(xml: string, built: Set<string | undefined>, entries: string[]): string {
  if (!entries.length) return xml
  const list = /<p:bldLst>([\s\S]*?)<\/p:bldLst>/.exec(xml)
  const others = (list?.[1] ?? '').replace(
    /<p:(bldP|bldGraphic)\b[^>]*\bspid="(\d+)"[^>]*?(?:\/>|>[\s\S]*?<\/p:\1>)/g,
    (entry, _name, spid: string) => (built.has(spid) ? '' : entry),
  )
  const written = `<p:bldLst>${entries.join('')}${others}</p:bldLst>`
  return list
    ? xml.replace(list[0], () => written)
    : xml.replace('</p:tnLst>', (end) => end + written)
}

const asParagraph = (steps: ChartStep[], a: SlideAnimation): SlideAnimation => {
  if (!a.chart) return a
  const { chart, ...rest } = a
  return { ...rest, paragraph: toNumber(steps, chart) }
}

function asChart(steps: ChartStep[], a: SlideAnimation): SlideAnimation {
  const chart = a.paragraph == null ? undefined : steps[a.paragraph - FIRST]
  if (!chart) return a
  const { paragraph: _step, ...rest } = a
  return { ...rest, chart }
}

const hasSteps = (xml: string, anims: SlideAnimation[]) =>
  anims.some((a) => a.chart) || /<a:(?:chart|bldChart)\b/.test(xml)

export const readSlideTimingXml: typeof animation.readSlideTimingXml = (bodySuffix) => {
  const steps: ChartStep[] = []
  return animation
    .readSlideTimingXml(stepsAsParagraphs(bodySuffix, steps))
    .map((a) => asChart(steps, a))
}

export const getSlideAnimations: typeof animation.getSlideAnimations = (slide) =>
  readSlideTimingXml(slide.bodySuffix)

export const patchSlideTimingXml: typeof animation.patchSlideTimingXml = (bodySuffix, anims) => {
  const slide = { bodySuffix } as Slide
  write(slide, anims, (items) => {
    slide.bodySuffix = animation.patchSlideTimingXml(slide.bodySuffix, items)
  })
  return slide.bodySuffix
}

export const setSlideAnimations: typeof animation.setSlideAnimations = (slide, anims) =>
  write(slide, anims, (items) => animation.setSlideAnimations(slide, items))

function write(
  slide: Slide,
  anims: SlideAnimation[],
  upstream: (items: SlideAnimation[]) => void,
): void {
  const before = slide.bodySuffix
  const steps = hasSteps(before, anims)
  const parts: ChartStep[] = []
  const given = steps ? stepsAsParagraphs(before, parts) : before
  slide.bodySuffix = given
  upstream(anims.map((a) => asParagraph(parts, a)))
  if (slide.bodySuffix === given) slide.bodySuffix = before
  else if (steps) slide.bodySuffix = paragraphsAsSteps(slide.bodySuffix, before, parts)
}
