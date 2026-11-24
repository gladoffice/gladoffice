// SPDX-License-Identifier: Apache-2.0
// Captions in the HyperFrames export (docs/spec/video.md, 10): one clip per cue on the root
// composition, above the scenes, each the caption page drawn by the HTML export's renderer
// (the layout the preview and the video export draw); and the cues as `captions.vtt`.
import { writeVtt } from '@gladoffice/platform/subtitles'
import type { LineMeasurer } from '../../keep/fit'
import type { ArtboardDocument, CaptionCue, Page } from '../../types'
import { createPage, createText } from '../../utils/factory'
import { captionStyle } from '../../video/captions'
import { captionPage, captionSpans } from '../video/captions'
import type { VideoPlan } from '../video/plan'

/** a cue on the composition's clock (ms) */
interface CueClip {
  cue: CaptionCue
  start: number
  end: number
}

/** the cues on the composition's clock, a cue across a cut as one clip */
export function cueClips(
  doc: Pick<ArtboardDocument, 'pages' | 'captions' | 'kind'>,
  plan: Pick<VideoPlan, 'pages'>,
): CueClip[] {
  const cues = doc.captions?.cues ?? []
  const out: CueClip[] = []
  for (const s of captionSpans(doc, plan)) {
    const last = out[out.length - 1]
    if (last && last.cue === cues[s.cue] && last.end === s.start) last.end = s.end
    else out.push({ cue: cues[s.cue]!, start: s.start, end: s.end })
  }
  return out
}

/** the cue clips' markup: `markup` draws a page as the HTML export does */
export function captionClips(
  doc: ArtboardDocument,
  clips: readonly CueClip[],
  markup: (page: Page) => string,
  zIndex: number,
  measurer?: LineMeasurer,
): string[] {
  const s = (ms: number) => String(Math.round(ms) / 1000)
  return clips.flatMap((c, i) => {
    const page = captionPage(doc, c.cue.start, measurer, false)
    if (!page) return []
    return [
      // an inline composition without a timeline on the captions track (video.md, 5, Contract)
      `<div id="caption-${i + 1}" class="clip caption" data-composition-id="caption-${i + 1}"` +
        ` data-no-timeline data-track-kind="captions" data-start="${s(c.start)}"` +
        ` data-duration="${s(c.end - c.start)}" data-track-index="5"` +
        ` data-width="${doc.width}" data-height="${doc.height}" style="z-index:${zIndex}">` +
        markup(page) +
        '</div>',
    ]
  })
}

/** the cues as a WebVTT file on the composition's clock, or undefined when there are none */
export function captionsVtt(clips: readonly CueClip[]): string | undefined {
  if (!clips.length) return undefined
  return writeVtt(clips.map((c) => ({ start: c.start, end: c.end, text: c.cue.text })))
}

/**
 * A page in the caption font holding every cue's text, so the export carries the caption
 * font with the glyphs the captions draw; null when the video has no captions.
 */
export function captionFontPage(doc: ArtboardDocument): Page | null {
  const cues = doc.captions?.cues ?? []
  if (doc.kind !== 'video' || !cues.length) return null
  const style = captionStyle(doc)
  return {
    ...createPage('transparent'),
    elements: [
      createText({
        text: cues.map((c) => c.text).join('\n'),
        fontFamily: style.font,
        fontWeight: 600,
      }),
    ],
  }
}
