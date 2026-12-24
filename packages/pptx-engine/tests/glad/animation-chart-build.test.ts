// SPDX-License-Identifier: Apache-2.0
// Chart builds of other files (docs/spec/pptx-mapping.md, Animations): each build keeps one
// <p:bldGraphic> when the slide's animations are written again, and a removed build leaves none.
import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { validatePptx, xmllintAvailable } from '../../../../tools/ooxml-validate/validate-pptx.mjs'
import {
  addElement,
  createBlankPptx,
  openPptx,
  patchSlideTimingXml,
  pruneTimingForSpids,
  readSlideTimingXml,
  savePptx,
  setSlideAnimations,
  type Slide,
  type SlideAnimation,
} from '../../src/glad'

const CHART = 4
const BOX = 5
const fade = (over: Partial<SlideAnimation>): SlideAnimation => ({
  spid: CHART,
  effect: 'fade',
  trigger: 'onClick',
  durationMs: 500,
  delayMs: 0,
  ...over,
})
const box = fade({ spid: BOX })
const steps = (step: 'category' | 'series', effect: SlideAnimation['effect'] = 'fade') =>
  [0, 1].map((index) => fade({ effect, chart: { step, index } }))
const background = fade({ chart: { step: 'gridLegend' } })
const buildTimingXml = (anims: SlideAnimation[]) =>
  patchSlideTimingXml('</p:sld>', anims).slice(0, -8)
const body = (timing: string) => `<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${timing}</p:sld>`
const builds = (xml: string) =>
  [...xml.matchAll(/<p:bldGraphic\b[\s\S]*?<\/p:bldGraphic>/g)].map((m) => m[0])
const groupsOf = (xml: string) =>
  [...xml.matchAll(/<p:cTn\b[^>]*presetClass=[^>]*\bgrpId="(\d+)"/g)].map((m) => Number(m[1]))
const bld = (grpId: number, attrs: string) =>
  `<p:bldGraphic spid="${CHART}" grpId="${grpId}"><p:bldSub><a:bldChart ${attrs}/></p:bldSub></p:bldGraphic>`

const slideOf = (bodySuffix: string, elements: object[] = []) =>
  ({ bodySuffix, elements, structureDirty: false }) as unknown as Slide

/** the timing PowerPoint writes with "Start animation by drawing the chart background" off */
const imported = (step: 'category' | 'series') =>
  body(
    buildTimingXml([...steps(step), box]).replace(
      /<p:bldLst>.*<\/p:bldLst>/,
      `<p:bldLst>${bld(0, `bld="${step}" animBg="0"`)}<p:bldP spid="${BOX}" grpId="0"/></p:bldLst>`,
    ),
  )

describe('chart builds from other files', () => {
  it.each(['category', 'series'] as const)(
    'a build by %s without its background step keeps its bldGraphic when another animation changes',
    (step) => {
      const anims = readSlideTimingXml(imported(step))
      expect(anims.map((a) => a.chart?.step)).toEqual([step, step, undefined])
      const out = patchSlideTimingXml(imported(step), [
        ...anims.slice(0, 2),
        { ...box, trigger: 'afterPrev' },
      ])
      expect(builds(out)).toEqual([bld(0, `bld="${step}" animBg="0"`)])
      expect(out).not.toContain(`<p:bldP spid="${CHART}"`)
    },
  )

  it('a build with its background step says nothing of animBg, whose default is true', () => {
    expect(builds(buildTimingXml([background, ...steps('series')]))).toEqual([
      bld(0, 'bld="series"'),
    ])
  })

  it('an entrance and an exit build without a background are two builds with their own groups', () => {
    const xml = buildTimingXml([...steps('category'), ...steps('category', 'fadeOut')])
    expect(groupsOf(xml)).toEqual([0, 0, 1, 1])
    expect(builds(xml)).toEqual([
      bld(0, 'bld="category" animBg="0"'),
      bld(1, 'bld="category" animBg="0"'),
    ])
  })

  it('a removed chart build takes its bldGraphic along when other animations stay', () => {
    const out = patchSlideTimingXml(imported('category'), [box])
    expect(builds(out)).toEqual([])
    expect(out).toContain(`<p:bldP spid="${BOX}" grpId="0"/>`)
  })

  it('a build turned into one effect on the whole chart leaves no build by parts', () => {
    const out = patchSlideTimingXml(imported('category'), [fade({}), box])
    expect(builds(out)).toEqual([])
    expect(out).toContain(`<p:bldP spid="${CHART}" grpId="0"/>`)
  })

  it('a chart animated as one object keeps its one entry', () => {
    const asOne = `<p:bldGraphic spid="${CHART}" grpId="0"><p:bldAsOne/></p:bldGraphic>`
    const xml = body(
      buildTimingXml([fade({}), box]).replace(`<p:bldP spid="${CHART}" grpId="0"/>`, asOne),
    )
    const slide = slideOf(xml, [
      {
        type: 'chart',
        id: 'chart_0',
        anchor: {
          originalXml: `<p:graphicFrame><p:cNvPr id="${CHART}" name=""/></p:graphicFrame>`,
        },
      },
    ])
    setSlideAnimations(slide, [fade({}), { ...box, trigger: 'afterPrev' }])
    const out = slide.bodySuffix
    expect(builds(out)).toEqual([asOne])
    expect(out).not.toContain(`<p:bldP spid="${CHART}"`)
    expect(out).toContain(`<p:bldP spid="${BOX}" grpId="0"/>`)
  })

  it('a build by series stays one when another shape plays after its background', () => {
    expect(builds(buildTimingXml([background, box, ...steps('series')]))).toEqual([
      bld(0, 'bld="series"'),
    ])
  })

  it('two entrance builds of one chart without a background stay two', () => {
    const xml = buildTimingXml([...steps('category'), ...steps('category')])
    expect(groupsOf(xml)).toEqual([0, 0, 1, 1])
    expect(builds(xml)).toEqual([
      bld(0, 'bld="category" animBg="0"'),
      bld(1, 'bld="category" animBg="0"'),
    ])
  })

  it('a build of one step edited into an effect on the whole chart rewrites the build list', () => {
    const slide = slideOf(body(buildTimingXml([steps('series')[0]!, box])))
    setSlideAnimations(slide, [fade({}), box])
    expect(builds(slide.bodySuffix)).toEqual([])
    expect(slide.bodySuffix).toContain(`<p:bldP spid="${CHART}" grpId="0"/>`)
  })

  it('the bldGraphic of a chart that a trigger still builds stays', () => {
    const trigger =
      '<p:seq><p:cTn id="900" nodeType="interactiveSeq"><p:childTnLst>' +
      `<p:set><p:cBhvr><p:tgtEl><p:spTgt spid="${CHART}"><p:graphicEl>` +
      '<a:chart seriesIdx="-4" categoryIdx="0" bldStep="category"/></p:graphicEl></p:spTgt>' +
      '</p:tgtEl></p:cBhvr></p:set>' +
      '</p:childTnLst></p:cTn></p:seq>'
    const xml = imported('category').replace('</p:seq>', `</p:seq>${trigger}`)
    expect(builds(patchSlideTimingXml(xml, [box]))).toHaveLength(1)
  })

  it('a deleted chart takes its bldGraphic along', () => {
    const slide = { bodySuffix: imported('category'), structureDirty: false } as unknown as Slide
    expect(pruneTimingForSpids(slide, new Set([CHART]))).toBe(true)
    expect(builds(slide.bodySuffix)).toEqual([])
    expect(slide.bodySuffix).toContain(`<p:bldP spid="${BOX}"`)
  })

  it.skipIf(!xmllintAvailable() && !process.env.CI)(
    'the written build lists follow the schema',
    async () => {
      const opened = await openPptx(await createBlankPptx())
      addElement(opened.deck.slides[0]!, {
        kind: 'rect',
        offset: { x: 0, y: 0, cx: 1000, cy: 1000 },
        paragraphs: [{ runs: [{ text: 'x' }] }],
      })
      const saved = await savePptx(opened)
      const name = 'ppt/slides/slide1.xml'
      const cleared = patchSlideTimingXml(imported('category'), [box])
      const kept = patchSlideTimingXml(imported('series'), [
        { ...box, delayMs: 100 },
        ...steps('series'),
      ])
      for (const timing of [cleared, kept]) {
        const zip = await JSZip.loadAsync(saved)
        const xml = await zip.file(name)!.async('string')
        const withTiming = xml.replace(
          '</p:sld>',
          () => /<p:timing>.*<\/p:timing>/.exec(timing)![0] + '</p:sld>',
        )
        expect(withTiming).not.toBe(xml)
        zip.file(name, withTiming)
        expect(await validatePptx(await zip.generateAsync({ type: 'uint8array' }))).toEqual([])
      }
    },
  )
})
