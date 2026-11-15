// SPDX-License-Identifier: Apache-2.0
// The choreographer's plan (docs/spec/motion.md, 4): page kinds, palettes, page plans,
// reports and options.
import type { DocMotion, ElementAnimation, PageCamera, TransitionEffect } from '../../types'
import type { AnimateMode } from '../auto'
import type { FamilyChoice, StyleCategories } from '../families'
import type { MotionLevel } from './levels'
import type { Registered } from './effects'
import type { ExistingMotion } from './existing'

// ── the plan

/** what a page is (section 4) */
export type ContentKind =
  | 'cover'
  | 'section'
  | 'content'
  | 'two-content'
  | 'comparison'
  | 'picture'
  | 'quote'
  | 'stats'
  | 'agenda'
  | 'team'
  | 'timeline'
  | 'chart'
  | 'list'
  | 'closing'
  | 'web'
  | 'app'
  | 'post'
  | 'banner'
  | 'invitation'
  | 'card'
  | 'announcement'
  | 'logo'
  | 'meme'
  // 7.13: the designs shown on screens
  | 'poster'
  | 'infographic'
  | 'collage'
  | 'thumbnail'

export interface Palette {
  S: string
  title?: string
  T: string
  P: string
  X: string
  X2?: string
  L?: string
}

export interface PagePlan {
  index: number
  content: ContentKind
  /** the page's hero element, and whether it took the signature */
  hero?: string
  signature: boolean
  /** element id → its effects (the first is `animation`, the rest `animations`) */
  elements: Map<string, ElementAnimation[]>
  /** the elements v1's plan or an earlier run animated that this plan leaves still */
  cleared: string[]
  /** undefined: keep the page's own; null: take it away */
  transition?: { effect: TransitionEffect; duration: number } | null
  advanceAfter?: number | null
  camera?: PageCamera | null
  /** depths written where inference would be wrong (cut-outs, 5.2) */
  depth: Map<string, number>
  /** transition, hero effect, content, direction (7.7) */
  fingerprint: [string, string, string, string]
  /** links added to an app's buttons, cards and rows (7.13): element id → its target */
  links?: Map<string, { page: string }>
}

export interface ChoreoReport {
  /** the intended effect ids and how often (elements, transitions, cameras) */
  intended: Record<string, number>
  /** what is written now */
  written: Record<string, number>
  /** intended → written, where they differ */
  fallbacks: Record<string, string>
  /** rules that could not be met yet (a loop with no element to carry it, …) */
  notes: string[]
}

export interface ChoreoPlan {
  level: MotionLevel
  mode: AnimateMode | null
  family: FamilyChoice
  palette: Palette
  motion: DocMotion
  parallax: boolean
  /** the template has cut-out pictures (the parallax share takes these first) */
  cutouts: boolean
  /** a page has a picture of a quarter of the page or more (a viewport, websites) */
  pictured: boolean
  /** the plan moves layers by depth (a camera, scroll parallax, a parallax push): as
   * intended, and as written now */
  depthMotion: { intended: boolean; written: boolean }
  existing: ExistingMotion
  /** why nothing is planned: `print-first`, `hand-made`, `not gated` */
  skip?: string
  pages: PagePlan[]
  report: ChoreoReport
}

export interface ChoreoOptions {
  /** a style's stylepick taxonomy category */
  categoryOf: StyleCategories
  /** default: the engine's registry */
  registered?: Registered
  /** a picture is a cut-out (its library record) */
  cutout?: (src: string) => boolean
  /** the template is in its category's parallax set (7.6); default: its own rule */
  parallax?: boolean
  /** force the gate (tests) */
  level?: MotionLevel
  /** a picture's subject (the picture library's `subject` and sentence), for the breeze */
  subject?: (src: string) => string
}
