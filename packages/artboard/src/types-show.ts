// SPDX-License-Identifier: Apache-2.0
// A deck's slide show settings (docs/spec/editors/design-slide-tools.md, Present button and
// its menu, and Custom slide shows).

/** a custom slide show: its slides as page ids, in play order */
export interface CustomShow {
  id: string
  name: string
  pages: string[]
}

/**
 * a slide that plays on a clock like a video scene (docs/spec/editors/design-animation.md,
 * Animated presentations): a segment ends at the next one's start, a pause point
 */
export interface SlideTimeline {
  /** ms */
  length: number
  /** sorted by `start` (ms), the first at 0; `notes`: that segment's speaker notes */
  segments: { start: number; notes?: string }[]
}

/** PowerPoint's Set Up Slide Show, as far as a deck keeps it (presProps.xml `p:showPr`) */
export interface ShowSettings {
  /** Loop until Esc: after the last slide the show starts again at the first */
  loop?: true
}
