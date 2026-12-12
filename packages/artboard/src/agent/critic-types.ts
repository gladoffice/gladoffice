// SPDX-License-Identifier: Apache-2.0
import type { StyleRules } from './style-never'

export type Severity = 'error' | 'warn' | 'info'
export const CRITIC_CHECKS = [
  'overflow',
  'letter-spacing',
  'off-page',
  'overlap',
  'crossing',
  'leftover',
  'text-on-picture',
  'contrast',
  'small-text',
  'orphan',
  'kinsoku',
  'misaligned',
  'uneven-gaps',
  'empty-area',
  'hollow-box',
  'fonts',
  'colors',
  'stretched',
  'upscaled',
  'empty-frame',
  'unlinked-page',
  'form-unsent',
  'cta-no-target',
  'style',
] as const
export type CriticCheck = (typeof CRITIC_CHECKS)[number]

/** [x, y, width, height] in page px */
export type Box = [number, number, number, number]

export interface CriticIssue {
  /** numbered from 1 in severity order; the overlay's tag */
  n: number
  check: CriticCheck
  severity: Severity
  /** 0-based */
  page: number
  ids: string[]
  box: Box
  message: string
  fix: string
}

/** a run as a canvas measures it */
export interface LayoutRun {
  text: string
  /** CSS font shorthand */
  font: string
  /** px */
  letterSpacing: number
}

/**
 * One paragraph's lines at a width: the text of each line, the widest line's width and, where
 * the layouter knows them, each line's own width (its glyphs, without trailing spaces).
 */
export interface TextLayouter {
  layout(runs: LayoutRun[], maxWidth: number): { lines: string[]; width: number; widths?: number[] }
}

/** the ground behind a text, measured on the page drawn without its text (relative luminance) */
export interface GroundSample {
  /** 10th and 90th percentile */
  lo: number
  hi: number
  /** the colours at those percentiles, where the caller has them */
  loRgb?: [number, number, number]
  hiRgb?: [number, number, number]
  /** standard deviation */
  std: number
}

export interface CriticOptions {
  layouter: TextLayouter
  /** 0-based; default every page */
  pages?: number[]
  /** the ground's pixels behind a box of a page, where the caller can draw */
  ground?: (page: number, box: Box) => GroundSample | undefined
  /**
   * text is measured with estimated advances (the CLI): text overflow and overlap are at
   * most warnings and say so
   */
  estimate?: boolean
  /** the document's style rules, where the host has them (critic-style.ts) */
  style?: StyleRules
  /** a picture's source size; default: read from a data URL's header */
  pictureSize?: (src: string) => { width: number; height: number } | undefined
}

export type Draft = Omit<CriticIssue, 'n'>

export type Rgb = [number, number, number]
