// SPDX-License-Identifier: Apache-2.0
import type { StylePromptKind } from './types'

/** Only categories with a matching prompt format pass a kind (editors.md, Style picker). */
const CATEGORY_KINDS: Record<string, StylePromptKind> = {
  presentation: 'deck',
  website: 'site',
  poster: 'poster',
  flyer: 'poster',
  'social-post': 'social',
  'social-story': 'social',
  'youtube-thumbnail': 'social',
  quote: 'social',
  announcement: 'social',
  'business-card': 'card',
  invitation: 'card',
  card: 'card',
  resume: 'doc',
  letterhead: 'doc',
  certificate: 'doc',
  menu: 'doc',
  newsletter: 'doc',
  planner: 'doc',
  calendar: 'doc',
  brochure: 'doc',
  doc: 'doc',
  worksheet: 'doc',
}

export const promptKindFor = (category?: string): StylePromptKind | undefined =>
  category ? CATEGORY_KINDS[category] : undefined
