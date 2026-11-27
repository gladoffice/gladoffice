// SPDX-License-Identifier: Apache-2.0
// What an element or a page is for (docs/spec/template-semantics.md, Roles): the values
// templates, the validator and "keep content when applying a template" share.
import type { DocKind } from './types'

export const TEXT_ROLES = [
  'title',
  'subtitle',
  'eyebrow',
  'heading',
  'body',
  'list', // Bullets, steps, or short parallel lines in one text box.
  'quote',
  'attribution',
  'stat',
  'stat-label', // The figure's explanation; a prominent page headline is still a title.
  'date',
  'time',
  'location', // A venue or address, including one identified by nearby event details.
  'cta',
  'caption',
  'label',
  'nav',
  'brand',
  'contact',
  'footer',
  'price',
  'name',
  'role-title',
  'page-number',
  'blank', // A write-in line of underscores: the form's design when content is kept.
  'tag', // A tag or category chip; links to its tag page in a website export.
  'author', // An article's byline name (`name` stays for people in team and quote bands).
  'lead', // A paragraph introducing a section or an article, larger than body.
  'legal', // Copyright and small print.
] as const
export const MEDIA_ROLES = ['picture', 'logo', 'icon', 'chart', 'table', 'video', 'qr'] as const
const STRUCTURE_ROLES = ['collection', 'item', 'section'] as const
export const ELEMENT_ROLES = [...TEXT_ROLES, ...MEDIA_ROLES, ...STRUCTURE_ROLES] as const

export const DECK_PAGE_ROLES = [
  'title',
  'section',
  'content',
  'two-content',
  'comparison',
  'picture',
  'quote',
  'stats',
  'agenda',
  'team',
  'timeline',
  'closing',
] as const
export const SITE_PAGE_ROLES = [
  'home',
  'about',
  'services',
  'work',
  'contact',
  'events',
  'article',
  'archive',
  'not-found',
  'other',
] as const
export const APP_PAGE_ROLES = [
  'onboarding',
  'home',
  'list',
  'detail',
  'form',
  'profile',
  'settings',
  'other',
] as const
export const PAGE_ROLES = [
  ...new Set([...DECK_PAGE_ROLES, ...SITE_PAGE_ROLES, ...APP_PAGE_ROLES]),
] as readonly PageRole[]

export const PAGE_ROLES_BY_KIND: Record<DocKind, readonly PageRole[]> = {
  deck: DECK_PAGE_ROLES,
  site: SITE_PAGE_ROLES,
  app: APP_PAGE_ROLES,
  design: [],
  video: [],
}

/** the band of a web page a `section` group is */
export const SECTION_KINDS = [
  'nav',
  'hero',
  'features',
  'gallery',
  'testimonial',
  'pricing',
  'team',
  'faq',
  'cta',
  'contact',
  'footer',
  'intro',
  'posts',
  'article',
  'newsletter',
] as const

export type ElementRole = (typeof ELEMENT_ROLES)[number]
export type PageRole =
  | (typeof DECK_PAGE_ROLES)[number]
  | (typeof SITE_PAGE_ROLES)[number]
  | (typeof APP_PAGE_ROLES)[number]
export type SectionKind = (typeof SECTION_KINDS)[number]
