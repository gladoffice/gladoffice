// SPDX-License-Identifier: Apache-2.0
/**
 * A document's motion category (docs/spec/motion.md): which effects, triggers and
 * transitions the Animate panel offers. Split from catalogue.ts, which re-exports it.
 */
import type { ArtboardDocument } from '../types'

export type MotionCategory = 'presentation' | 'website' | 'app' | 'video' | 'design' | 'print'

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
