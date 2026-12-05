// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
/** Canonical template categories — every template uses exactly one */
export const TEMPLATE_CATEGORIES = [
  {
    id: 'social-post',
    label: 'Social Post',
    width: 1080,
    height: 1080,
  },
  { id: 'social-story', label: 'Story', width: 1080, height: 1920 },
  // a still 9:16 design, apart from Social Post and the Video editor's Story
  // (docs/spec/template-semantics.md, Design templates from video templates)
  { id: 'vertical-post', label: 'Vertical Post', width: 1080, height: 1920 },
  {
    id: 'presentation',
    label: 'Presentation',
    width: 1920,
    height: 1080,
  },
  { id: 'poster', label: 'Poster', width: 1296, height: 1728 },
  { id: 'flyer', label: 'Flyer', width: 794, height: 1123 },
  {
    id: 'business-card',
    label: 'Business Card',
    width: 525,
    height: 300,
  },
  { id: 'resume', label: 'Resume', width: 816, height: 1056 },
  {
    id: 'letterhead',
    label: 'Letterhead',
    width: 816,
    height: 1056,
  },
  {
    id: 'invitation',
    label: 'Invitation',
    width: 1000,
    height: 1400,
  },
  {
    id: 'certificate',
    label: 'Certificate',
    width: 1123,
    height: 794,
  },
  { id: 'menu', label: 'Menu', width: 794, height: 1123 },
  { id: 'newsletter', label: 'Newsletter', width: 816, height: 1056 },
  {
    id: 'youtube-thumbnail',
    label: 'YouTube Thumbnail',
    width: 1280,
    height: 720,
  },
  { id: 'banner', label: 'Banner', width: 1500, height: 500 },
  { id: 'card', label: 'Card', width: 1400, height: 1000 },
  {
    id: 'infographic',
    label: 'Infographic',
    width: 800,
    height: 2000,
  },
  { id: 'logo', label: 'Logo', width: 500, height: 500 },
  { id: 'quote', label: 'Quote|template category', width: 1080, height: 1080 },
  {
    id: 'announcement',
    label: 'Announcement',
    width: 1080,
    height: 1350,
  },
  {
    id: 'planner',
    label: 'Planner & Schedule',
    width: 816,
    height: 1056,
  },
  { id: 'calendar', label: 'Calendar', width: 1123, height: 794 },
  { id: 'brochure', label: 'Brochure', width: 1123, height: 794 },
  { id: 'email', label: 'Email', width: 600, height: 1100 },
  {
    id: 'video',
    label: 'Landscape Video',
    width: 1920,
    height: 1080,
  },
  {
    id: 'mobile-video',
    label: 'Mobile Video',
    width: 1080,
    height: 1920,
  },
  {
    id: 'photo-collage',
    label: 'Photo Collage',
    width: 1080,
    height: 1080,
  },
  { id: 'doc', label: 'Printable page', width: 816, height: 1056 },
  {
    id: 'whiteboard',
    label: 'Whiteboard',
    width: 1920,
    height: 1080,
  },
  { id: 'website', label: 'Website', width: 1440, height: 1024 },
  {
    id: 'worksheet',
    label: 'Worksheet',
    width: 816,
    height: 1056,
  },
  {
    id: 'mobile-app',
    label: 'Mobile App',
    width: 390,
    height: 844,
  },
] as const

export type TemplateCategoryId = (typeof TEMPLATE_CATEGORIES)[number]['id']

/**
 * The category's name as an artboard UI key: the gallery translates it with the artboard i18n,
 * and English shows the part before a `|` (a context, docs/spec/i18n.md: `Quote|template
 * category`, apart from the quotation-mark shape's `Quote`)
 */
export function categoryLabel(id: string): string {
  return TEMPLATE_CATEGORIES.find((c) => c.id === id)?.label ?? id
}
