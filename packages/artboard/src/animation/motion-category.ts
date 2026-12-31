// SPDX-License-Identifier: Apache-2.0
/**
 * A document's motion category (docs/spec/motion.md): which effects, triggers and
 * transitions the Animate panel offers. Split from catalogue.ts, which re-exports it.
 */
import type { ArtboardDocument, ElementAnimation } from '../types'

export type MotionCategory = 'presentation' | 'website' | 'app' | 'video' | 'design' | 'print'

type Trigger = ElementAnimation['trigger']

/** the triggers a category offers, in the order the panel shows them */
export const CATEGORY_TRIGGERS: Readonly<Record<MotionCategory, readonly Trigger[]>> = {
  presentation: ['auto', 'click', 'loop'],
  website: ['auto', 'loop', 'hover', 'scroll'],
  app: ['auto', 'hover'],
  video: ['auto', 'loop'],
  design: ['auto', 'loop'],
  print: [],
}

/** a trigger's English label (websites play `auto` entrances as they scroll into view) */
export function triggerLabel(trigger: Trigger, category: MotionCategory): string {
  if (trigger === 'auto')
    return category === 'website' ? 'When scrolled into view' : 'With the page'
  return { click: 'On click', loop: 'Loop', hover: 'On hover', scroll: 'On scroll' }[trigger]
}

/** the motion category of each template category; every other one is print-first */
const TEMPLATE_CATEGORIES: Readonly<Record<string, MotionCategory>> = {
  presentation: 'presentation',
  website: 'website',
  'mobile-app': 'app',
  video: 'video',
  'mobile-video': 'video',
  'social-story': 'video',
  'social-post': 'design',
  'vertical-post': 'design',
  banner: 'design',
  invitation: 'design',
  card: 'design',
  announcement: 'design',
  // every design shown on screens moves (docs/spec/motion.md, 7.13)
  quote: 'design',
  poster: 'design',
  flyer: 'design',
  infographic: 'design',
  'photo-collage': 'design',
  'youtube-thumbnail': 'design',
  logo: 'design',
}

/** the gallery category of the template the document was made from, when the host knows it */
export const templateCategory = (
  templates: { index: readonly { id: string; category?: string }[] } | undefined,
  doc: Pick<ArtboardDocument, 'template'>,
): string | undefined =>
  doc.template ? templates?.index.find((s) => s.id === doc.template)?.category : undefined

/**
 * The document's motion category: a video document's is always video
 * (docs/spec/video.md, 1); else its template's gallery category when known, else its
 * kind (a design with timed pages is a video).
 */
export function motionCategory(
  doc: Pick<ArtboardDocument, 'kind' | 'pages' | 'width' | 'height'>,
  templateCategory?: string,
): MotionCategory {
  if (doc.kind === 'video') return 'video'
  if (templateCategory) return TEMPLATE_CATEGORIES[templateCategory] ?? 'print'
  const kind = doc.kind ?? (doc.pages.length > 1 && doc.width > doc.height ? 'deck' : 'design')
  if (kind === 'deck') return 'presentation'
  if (kind === 'site') return 'website'
  if (kind === 'app') return 'app'
  return doc.pages.some((p) => p.advanceAfter !== undefined) ? 'video' : 'design'
}
