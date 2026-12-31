// SPDX-License-Identifier: Apache-2.0
// A recorded talk as PowerPoint's own narration (docs/spec/editors/design-slide-tools.md, Record a
// talk, PowerPoint), written onto a finished file, so that a save never takes it for the deck's.
import type { SlideNarration } from '@gladoffice/artboard/capabilities'
import {
  addMedia,
  deleteElement,
  elementSpid,
  getSlideAnimations,
  narrationSpids,
  openPptx,
  passesOf,
  savePptx,
  setShowNarration,
  setSlideAdvanceTime,
  setSlideAnimations,
  type OpenedPptx,
  type Slide,
  type SlideAnimation,
} from '@gladoffice/pptx-engine'
import { normalizedTimingXml, patchMediaTimingXml } from './media-timing'
import { P14, P15 } from './transitions'
import { settledTiming } from './triggers'

/** PowerPoint's size for a narration's icon */
const ICON = 304800
/** the extensions of [MS-PPTX] 2.2.14 (a shape that is narration) and 2.2.6 (the laser, the show's events) */
const NARRATION = `<p:ext uri="{42D2F446-02D8-4167-A562-619A0277C38B}"><p15:isNarration xmlns:p15="${P15}" val="1"/></p:ext>`
const LASER = '{3A86A75C-4F4B-4683-9AE1-C65F6400EC91}'
const EVENTS = '{E180D4A7-C9FB-4DFB-919C-405C955672EB}'

type Kind = 'audio' | 'video'

const outline = (prst: string, adj?: number) =>
  `<a:prstGeom prst="${prst}"><a:avLst>${adj ? `<a:gd name="adj" fmla="val ${adj}"/>` : ''}</a:avLst></a:prstGeom>`
/** the camera picture's shapes; a hexagon's corners are a quarter of its width from the sides */
const OUTLINES: Record<SlideNarration['pictures'][number]['shape'], string> = {
  rectangle: outline('roundRect', 8000),
  round: outline('ellipse'),
  hexagon: outline('hexagon', 28868),
  heart: outline('heart'),
}

/** The clip's node as PowerPoint writes a narration's: hidden unless it plays, and no click ends it. */
const mediaNode = (kind: Kind, spid: number) =>
  `<p:${kind}${kind === 'audio' ? ' isNarration="1"' : ''}><p:cMediaNode vol="80000" showWhenStopped="0">` +
  '<p:cTn id="1" fill="hold" display="0"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst>' +
  (kind === 'audio'
    ? '<p:endCondLst><p:cond evt="onStopAudio" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:endCondLst>'
    : '') +
  `</p:cTn><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl></p:cMediaNode></p:${kind}>`

/** The slide's automatic effects with `plays` among them, each at the time it has. */
function withPlays(anims: SlideAnimation[], plays: { at: number; anim: SlideAnimation }[]) {
  const click = anims.findIndex((a) => a.trigger === 'onClick' || a.triggerSpid != null)
  const auto = click < 0 ? anims : anims.slice(0, click)
  let start = 0
  let end = 0
  const placed = auto.map((anim) => {
    start = (anim.trigger === 'afterPrev' ? end : start) + Math.max(0, anim.delayMs)
    end = start + Math.max(1, anim.durationMs) * passesOf(anim.presetXml)
    return { at: start, anim }
  })
  let before = 0
  const chain = [...plays, ...placed]
    .sort((a, b) => a.at - b.at)
    .map(({ at, anim }, k): SlideAnimation => {
      const delayMs = at - before
      before = at
      return { ...anim, trigger: k ? 'withPrev' : 'afterPrev', delayMs }
    })
  return [...chain, ...anims.slice(auto.length)]
}

/** The extensions of the slide without those of an earlier recording, and with the laser's. */
function withLaser(slide: Slide, laser: SlideNarration['laser'], size: { cx: number; cy: number }) {
  const own = new RegExp(`<p:ext uri="(?:\\${LASER}|\\${EVENTS})">[\\s\\S]*?</p:ext>`, 'g')
  const xml = slide.bodySuffix
    .replace(own, '')
    .replace(/<p:extLst(?:\/>|>\s*<\/p:extLst>)(\s*<\/p:sld>)/, '$1')
  const trails = laser.map(
    (trail) =>
      `<p14:tracePtLst>${trail
        .map(
          ([t, x, y]) =>
            `<p14:tracePt t="${Math.round(t)}" x="${Math.round(x * size.cx)}" y="${Math.round(y * size.cy)}"/>`,
        )
        .join('')}</p14:tracePtLst>`,
  )
  const ext = trails.length
    ? `<p:ext uri="${LASER}"><p14:laserTraceLst xmlns:p14="${P14}">${trails.join('')}</p14:laserTraceLst></p:ext>`
    : ''
  slide.bodySuffix = !ext
    ? xml
    : /<\/p:extLst>\s*<\/p:sld>\s*$/.test(xml)
      ? xml.replace(/<\/p:extLst>\s*<\/p:sld>\s*$/, (end) => ext + end)
      : xml.replace(/<\/p:sld>\s*$/, (end) => `<p:extLst>${ext}</p:extLst>${end}`)
}

/** as PowerPoint does: what is recorded for a slide replaces what was */
function clear(opened: OpenedPptx, slide: Slide) {
  const old = new Set(narrationSpids(slide))
  for (const el of [...slide.elements])
    // a group it was put into holds what is not a narration too
    if (
      el.type === 'picture' &&
      (old.has(elementSpid(el) ?? -1) ||
        /<p15:isNarration\b[^>]*\bval="(?:1|true)"/.test(el.anchor.originalXml))
    )
      deleteElement(opened, slide, el.id)
}

function narrate(opened: OpenedPptx, talk: SlideNarration) {
  const { size, slides } = opened.deck
  clear(opened, slides[talk.slide]!)
  const plays: { at: number; anim: SlideAnimation }[] = []
  const nodes: { spid: number; kind: Kind; loop: false; rawXml: string }[] = []
  const add = (
    kind: Kind,
    { bytes, at, duration }: { bytes: Uint8Array; at: number; duration: number },
    media: Omit<Parameters<typeof addMedia>[2], 'kind' | 'bytes' | 'ext'>,
    edit = (xml: string) => xml,
  ) => {
    const ext = kind === 'audio' ? 'm4a' : 'mp4'
    const added = addMedia(opened, talk.slide, { kind, bytes, ext, ...media })
    const el = added?.slide.elements.find((e) => e.id === added.elementId)
    const spid = el && elementSpid(el)
    if (!el || spid == null) throw new Error('A narration could not be written')
    el.anchor.originalXml = edit(
      el.anchor.originalXml.replace('</p:extLst></p:nvPr>', (end) => NARRATION + end),
    )
    const anim = { spid, effect: 'mediaPlay', trigger: 'withPrev', delayMs: 0 } as const
    plays.push({ at, anim: { ...anim, durationMs: Math.round(duration), mediaKind: kind } })
    nodes.push({ spid, kind, loop: false, rawXml: mediaNode(kind, spid) })
  }
  for (const { box, crop, shape, poster, ...clip } of talk.pictures)
    add(
      'video',
      clip,
      {
        offset: {
          x: Math.round(box.x * size.cx),
          y: Math.round(box.y * size.cy),
          cx: Math.round(box.width * size.cx),
          cy: Math.round(box.height * size.cy),
        },
        ...(poster ? { poster: { bytes: poster, ext: 'jpg' } } : {}),
      },
      (xml) => {
        const [x, y] = [crop.x, crop.y].map((share) => Math.round(share * 100000))
        return xml
          .replace(
            '<a:stretch>',
            () => `<a:srcRect l="${x}" t="${y}" r="${x}" b="${y}"/><a:stretch>`,
          )
          .replace('<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>', () => OUTLINES[shape])
      },
    )
  if (talk.voice)
    add(
      'audio',
      { ...talk.voice, at: 0 },
      {
        offset: { x: size.cx - ICON, y: size.cy - ICON, cx: ICON, cy: ICON },
      },
    )
  // the slide as it is now: each clip added read it anew
  const slide = opened.deck.slides[talk.slide]!
  if (plays.length) {
    slide.bodySuffix = normalizedTimingXml(slide.bodySuffix)
    setSlideAnimations(slide, withPlays(getSlideAnimations(slide), plays))
    slide.bodySuffix = settledTiming(patchMediaTimingXml(slide.bodySuffix, nodes))
  }
  setSlideAdvanceTime(slide, Math.round(talk.advance))
  withLaser(slide, talk.laser, size)
  slide.structureDirty = true
}

/** The file with the recorded talk on its slides, which then go on by themselves. */
export async function writeNarration(
  bytes: Uint8Array,
  talk: readonly SlideNarration[],
): Promise<Uint8Array> {
  const opened = await openPptx(bytes)
  for (const slide of talk) narrate(opened, slide)
  setShowNarration(opened)
  return savePptx(opened)
}
