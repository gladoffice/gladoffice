// SPDX-License-Identifier: Apache-2.0
// From the design editor (same author as GladOffice); see NOTICE.
import type { SizePreset } from '../types'

/** Canonical design sizes, also used to classify templates in the gallery */
const SIZE_PRESETS: SizePreset[] = [
  { name: 'Instagram Post', width: 1080, height: 1080, category: 'social' },
  { name: 'Instagram Story', width: 1080, height: 1920, category: 'social' },
  { name: 'Facebook Post', width: 1200, height: 630, category: 'social' },
  { name: 'Facebook Cover', width: 1640, height: 859, category: 'social' },
  { name: 'X / Twitter Post', width: 1600, height: 900, category: 'social' },
  { name: 'YouTube Thumbnail', width: 1280, height: 720, category: 'social' },
  { name: 'LinkedIn Banner', width: 1584, height: 396, category: 'social' },
  { name: 'Pinterest Pin', width: 1000, height: 1500, category: 'social' },
  { name: 'Presentation 16:9', width: 1920, height: 1080, category: 'presentation' },
  { name: 'Presentation 4:3', width: 1024, height: 768, category: 'presentation' },
  { name: 'Poster 18×24 in', width: 1296, height: 1728, category: 'print' },
  { name: 'Poster A3', width: 1191, height: 1684, category: 'print' },
  { name: 'Flyer A4', width: 794, height: 1123, category: 'print' },
  { name: 'Flyer A5', width: 559, height: 794, category: 'print' },
  { name: 'Letter / Document', width: 816, height: 1056, category: 'document' },
  { name: 'A4 Document', width: 794, height: 1123, category: 'document' },
  { name: 'Resume', width: 816, height: 1056, category: 'document' },
  { name: 'Business Card', width: 525, height: 300, category: 'print' },
  { name: 'Invitation 5×7 in', width: 1500, height: 2100, category: 'print' },
  { name: 'Card (landscape)', width: 2100, height: 1500, category: 'print' },
  { name: 'Certificate', width: 1123, height: 794, category: 'document' },
  { name: 'Menu', width: 794, height: 1123, category: 'print' },
  { name: 'Banner 728×90', width: 728, height: 90, category: 'marketing' },
  { name: 'Banner 1500×500', width: 1500, height: 500, category: 'marketing' },
  { name: 'Logo', width: 500, height: 500, category: 'marketing' },
  { name: 'Desktop Wallpaper', width: 1920, height: 1080, category: 'marketing' },
  { name: 'Infographic', width: 800, height: 2000, category: 'marketing' },
  { name: 'Zoom Background', width: 1920, height: 1080, category: 'marketing' },
  // a video's sizes (docs/spec/video.md, 1)
  { name: 'Video 16:9', width: 1920, height: 1080, category: 'video' },
  { name: 'Video 9:16', width: 1080, height: 1920, category: 'video' },
  { name: 'Video 1:1', width: 1080, height: 1080, category: 'video' },
  { name: 'Video 4:5', width: 1080, height: 1350, category: 'video' },
  { name: 'Video 4:3', width: 1440, height: 1080, category: 'video' },
  { name: 'Video 21:9', width: 2560, height: 1080, category: 'video' },
  { name: 'Custom', width: 1080, height: 1080, category: 'custom' },
]

/**
 * The sizes Resize offers a document of this kind (docs/spec/editors.md, Resize by kind):
 * every size in a design, slide sizes in a deck, video sizes in a video
 * (docs/spec/video.md, 1), none on a website or app.
 */
export function resizePresets(kind: string): SizePreset[] {
  if (kind === 'site' || kind === 'app') return []
  const only = kind === 'deck' ? 'presentation' : kind === 'video' ? 'video' : null
  return SIZE_PRESETS.filter(
    (p) => p.category !== 'custom' && (only === null || p.category === only),
  )
}

/** whether Resize is offered for this kind: not on a website or app */
export const canResize = (kind: string): boolean => kind !== 'site' && kind !== 'app'
