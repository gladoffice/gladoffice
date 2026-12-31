// SPDX-License-Identifier: Apache-2.0
// The compiled film of the CLI's design page (design-page.ts), kept between its moments
// (docs/spec/video.md, 6, render --time): compiling a long film took several seconds a
// picture. The page script holds one document, which nothing changes once it is drawn.
import type { ArtboardDocument, Page } from '@gladoffice/artboard/types'
import { buildTimeline, pageContext, type Timeline } from '@gladoffice/artboard/animation/timeline'
import { loadPresetPlayer } from '@gladoffice/artboard/animation/preset-player'
import { planVideo, type VideoPlan } from '@gladoffice/artboard/export/video/plan'

const plans = new WeakMap<ArtboardDocument, VideoPlan>()
const timelines = new WeakMap<Page, Timeline>()

/** the film's plan, as its MP4 export has it with `perPage` ms a page */
export async function planOf(doc: ArtboardDocument, perPage: number): Promise<VideoPlan> {
  // a plan made without the player of PowerPoint's effects would be kept without them
  await loadPresetPlayer(doc.pages)
  let plan = plans.get(doc)
  if (!plan) {
    plans.set(doc, (plan = planVideo(doc, { perPage, holds: true })))
    for (const p of plan.pages) timelines.set(doc.pages[p.index]!, p.timeline)
  }
  return plan
}

/** a page's timeline, as it plays from its start; `page` is a page of one document */
export function timelineOf(doc: ArtboardDocument, page: Page): Timeline {
  let timeline = timelines.get(page)
  if (!timeline) timelines.set(page, (timeline = buildTimeline(page, pageContext(doc, page))))
  return timeline
}
