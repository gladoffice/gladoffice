// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
export type Orientation = 'portrait' | 'landscape'

/** A size Resize offers (docs/spec/editors/presentation.md, Size presets). */
export type SizePreset = {
  /** stable id, unique in the catalogue */
  id: string
  /** English name, translated; `{size}` stands for `size` in the chosen orientation */
  name: string
  /** in its usual orientation */
  width: number
  height: number
  /** paper, print, social, presentation, web or video */
  category: string
  /** the size or ratio a name holds, in the usual orientation: [a, b, separator] */
  size?: [number, number, ':' | ' × ']
  /** English uses, translated and shown under the size */
  hint?: string
}

/**
 * The size catalogue (docs/spec/editors/presentation.md, Size presets): each size once, in
 * its usual orientation, in the order a design lists them: paper first (CSS px at 96 px to
 * the inch), then print, the slide sizes, social and web; the video sizes only a video offers.
 */
const SIZE_PRESETS: SizePreset[] = [
  // paper, 96 px to the inch
  { id: 'a3', name: 'A3', width: 1123, height: 1587, category: 'paper', hint: 'Poster' },
  {
    id: 'a4',
    name: 'A4',
    width: 794,
    height: 1123,
    category: 'paper',
    hint: 'Flyer, document, menu, certificate',
  },
  { id: 'a5', name: 'A5', width: 559, height: 794, category: 'paper', hint: 'Flyer, booklet' },
  { id: 'a6', name: 'A6', width: 397, height: 559, category: 'paper', hint: 'Postcard' },
  {
    id: 'us-letter',
    name: 'US Letter',
    width: 816,
    height: 1056,
    category: 'paper',
    hint: 'Document, resume, newsletter',
  },
  { id: 'us-legal', name: 'US Legal', width: 816, height: 1344, category: 'paper' },
  {
    id: 'tabloid',
    name: 'Tabloid',
    width: 1056,
    height: 1632,
    category: 'paper',
    hint: 'Poster, newsletter',
  },
  // print
  {
    id: 'poster-18-24',
    name: '{size} in poster',
    width: 1296,
    height: 1728,
    category: 'print',
    size: [18, 24, ' × '],
  },
  {
    id: 'card-5-7',
    name: '{size} in card',
    width: 1500,
    height: 2100,
    category: 'print',
    size: [5, 7, ' × '],
    hint: 'Invitation, greeting card',
  },
  { id: 'business-card', name: 'Business Card', width: 525, height: 300, category: 'print' },
  // screen: slides at PowerPoint's 144 px to the inch, right after business card
  {
    id: 'presentation-16-9',
    name: '{size} presentation',
    width: 1920,
    height: 1080,
    category: 'presentation',
    size: [16, 9, ':'],
    hint: 'Screen, wallpaper, video call background',
  },
  {
    id: 'presentation-4-3',
    name: '{size} presentation',
    width: 1440,
    height: 1080,
    category: 'presentation',
    size: [4, 3, ':'],
  },
  // social
  { id: 'instagram-post', name: 'Instagram Post', width: 1080, height: 1080, category: 'social' },
  {
    id: 'instagram-4-5',
    name: '{size} Instagram post',
    width: 1080,
    height: 1350,
    category: 'social',
    size: [4, 5, ':'],
  },
  { id: 'facebook-post', name: 'Facebook Post', width: 1200, height: 630, category: 'social' },
  { id: 'facebook-cover', name: 'Facebook Cover', width: 1640, height: 624, category: 'social' },
  { id: 'x-post', name: 'X / Twitter Post', width: 1600, height: 900, category: 'social' },
  { id: 'x-header', name: 'X / Twitter Header', width: 1500, height: 500, category: 'social' },
  { id: 'linkedin-banner', name: 'LinkedIn Banner', width: 1584, height: 396, category: 'social' },
  {
    id: 'youtube-thumbnail',
    name: 'YouTube Thumbnail',
    width: 1280,
    height: 720,
    category: 'social',
  },
  { id: 'pinterest-pin', name: 'Pinterest Pin', width: 1000, height: 1500, category: 'social' },
  // web
  {
    id: 'web-banner',
    name: 'Web Banner',
    width: 728,
    height: 90,
    category: 'web',
    hint: 'Leaderboard ad',
  },
  { id: 'logo', name: 'Logo', width: 500, height: 500, category: 'web' },
  { id: 'infographic', name: 'Infographic', width: 800, height: 2000, category: 'web' },
  // a video's sizes (docs/spec/video.md, 1)
  ...(
    [
      [1920, 1080, 16, 9],
      [1080, 1080, 1, 1],
      [1080, 1350, 4, 5],
      [1440, 1080, 4, 3],
      [2560, 1080, 21, 9],
    ] as const
  ).map(([width, height, a, b]): SizePreset => ({
    id: `video-${a}-${b}`,
    name: '{size} video',
    width,
    height,
    category: 'video',
    size: [a, b, ':'],
  })),
]

/**
 * The sizes Resize offers a document of this kind (docs/spec/editors/presentation.md, Resize
 * by kind): the design sizes in a design, slide sizes in a deck, video sizes in a video
 * (docs/spec/video.md, 1), none on a website or app.
 */
export function resizePresets(kind: string): SizePreset[] {
  if (kind === 'site' || kind === 'app') return []
  if (kind === 'deck') return SIZE_PRESETS.filter((p) => p.category === 'presentation')
  if (kind === 'video') return SIZE_PRESETS.filter((p) => p.category === 'video')
  return SIZE_PRESETS.filter((p) => p.category !== 'video')
}

/** whether Resize is offered for this kind: not on a website or app */
export const canResize = (kind: string): boolean => kind !== 'site' && kind !== 'app'

/** the orientation Resize starts on: the document's own, portrait for a square one */
export const startOrientation = (width: number, height: number): Orientation =>
  width > height ? 'landscape' : 'portrait'

/** a size in an orientation; a square one stays as it is */
export function turned(
  p: Pick<SizePreset, 'width' | 'height'>,
  orientation: Orientation,
): { width: number; height: number } {
  const long = Math.max(p.width, p.height)
  const short = Math.min(p.width, p.height)
  return orientation === 'portrait'
    ? { width: short, height: long }
    : { width: long, height: short }
}

/** the `{size}` a preset's name holds, turned with the orientation ("16:9", "9:16") */
export function sizeParam(p: SizePreset, orientation: Orientation): string {
  if (!p.size) return ''
  const [a, b, separator] = p.size
  const flip = p.width > p.height !== (orientation === 'landscape') && p.width !== p.height
  return flip ? `${b}${separator}${a}` : `${a}${separator}${b}`
}

/** a quick size a new design or video offers on its empty first page */
export interface NewSize {
  id: string
  /** English, translated: the size's short name and its shape */
  label: string
  shape: string
  width: number
  height: number
}

/**
 * The new-document sizes (docs/spec/editors/presentation.md, New-document sizes): the first
 * is the one a new document opens in; More opens Resize for the rest.
 */
export const NEW_SIZES: Record<'design' | 'video', NewSize[]> = {
  design: [
    { id: 'a4-portrait', label: 'A4', shape: 'Portrait', width: 794, height: 1123 },
    { id: 'a4-landscape', label: 'A4', shape: 'Landscape', width: 1123, height: 794 },
    { id: 'square', label: '1:1', shape: 'Square', width: 1080, height: 1080 },
  ],
  video: [
    { id: '16:9', label: '16:9', shape: 'Landscape', width: 1920, height: 1080 },
    { id: '9:16', label: '9:16', shape: 'Portrait', width: 1080, height: 1920 },
    { id: '1:1', label: '1:1', shape: 'Square', width: 1080, height: 1080 },
  ],
}

/**
 * Whether a document's empty first page offers the new-document sizes: a design or a video
 * with one page and nothing on it. The page then shows whole, so the chooser is in view.
 */
export function offersNewSizes(doc: {
  kind?: string
  pages: readonly { elements: readonly unknown[] }[]
}): boolean {
  const kind = doc.kind ?? 'design'
  return (
    (kind === 'design' || kind === 'video') &&
    doc.pages.length === 1 &&
    doc.pages[0]!.elements.length === 0
  )
}
