// SPDX-License-Identifier: Apache-2.0
// A deck's slide show settings (docs/spec/editors/design-slide-tools.md, Present button and
// its menu, Record a talk, and Custom slide shows).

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

/** a slide while it was on show in a recorded talk; every time is ms on the recording's clock */
export interface TalkSlide {
  /** the page's id */
  page: string
  at: number
  /** it was come back to: shown finished */
  back?: true
  /** a followed zoom brought it: it zoomed in instead of its own transition */
  zoom?: true
  /**
   * the clicks that played a build of it; of a slide with a timeline, by turns when it came to a
   * pause point (or its end) and when a click played on
   */
  clicks?: number[]
  /** the clicks on elements that start effects of their own */
  on?: { at: number; id: string }[]
}

export interface TalkStroke {
  /** the page's id */
  page: string
  at: number
  end: number
  gone?: number
  /** an SVG path of M and L in page px */
  d: string
  highlighter?: true
}

/** a stretch of sound or picture recorded while a slide was on show */
export interface TalkClip {
  /** a data URL */
  src: string
  at: number
  duration: number
}

export const TALK_CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const
export const TALK_SIZES = ['small', 'medium', 'large'] as const
export const TALK_SHAPES = ['rectangle', 'round', 'hexagon', 'heart'] as const

/** where and how the presenter's camera picture stands over the slides */
export interface TalkCameraLook {
  /** absent: bottom right */
  corner?: (typeof TALK_CORNERS)[number]
  /** in place of a corner: how far right and down it is, as shares of the room the slide leaves it */
  place?: [x: number, y: number]
  /** absent: medium */
  size?: (typeof TALK_SIZES)[number]
  /** absent: a rectangle */
  shape?: (typeof TALK_SHAPES)[number]
}

export interface TalkCamera extends TalkCameraLook {
  clips: TalkClip[]
  /** the ids of the pages shown without it */
  hidden?: string[]
}

/** a deck presented once and kept (docs/spec/editors/design-slide-tools.md, Record a talk) */
export interface TalkRecording {
  duration: number
  /** the voice, in order of time; absent when nothing was heard */
  voice?: TalkClip[]
  camera?: TalkCamera
  /** in the order shown, a slide as often as it was */
  slides: TalkSlide[]
  /** when the screen was black or white */
  screens?: { at: number; end: number; color: 'black' | 'white' }[]
  /** the pen's strokes: drawn from `at` to `end`, there until `gone` (absent: not erased) */
  ink?: TalkStroke[]
  /** the laser's trails: [ms, x, y] in page px on the slide shown then */
  laser?: [at: number, x: number, y: number][][]
}
