// SPDX-License-Identifier: MIT
/**
 * Globals the tools use that the standard library types lack, for the tools' type check
 * (tsconfig.tools.json). In a browser page: the functions the artboard's render harness (packages/artboard/dev/src/render.ts and
 * settle.ts) puts on `window`, as the tools call them inside `page.evaluate` (the harness
 * declares the same signatures for itself), and an exported page's timeline. In Node:
 * `JSON.rawJSON` (Node 21 and later).
 */
import type { ColorScheme, Page, Template } from '../../../artboard/src/types'

type Box = [number, number, number, number]

declare global {
  /** a step of an exported page's animation timeline, as the website QA scan reads it */
  type TimelineStep = {
    id: string
    on?: string[]
    gl?: unknown
    parts?: { part: string }[]
    effect?: string
    kf?: { opacity?: number }[]
  }
  /** the exported page's animation timeline (`var TIMELINE`, when it has one) */
  var TIMELINE:
    | {
        auto?: TimelineStep[]
        clicks?: TimelineStep[][]
        loops?: TimelineStep[]
        hover?: TimelineStep[]
        scroll?: TimelineStep[]
        scrub?: TimelineStep[]
      }
    | undefined
  interface JSON {
    /** a JSON text `JSON.stringify` writes as it is */
    rawJSON(text: string): unknown
  }
  interface Window {
    __convertSite: (
      t: Template,
      opts?: { rtl?: boolean; kind?: 'site' | 'app' },
    ) => Promise<{
      doc: Template
      report: {
        page: string
        drift: number
        worst?: string
        stuck: number
        wrappers: number
        moved: [string, number, number][]
        stuckIds: string[]
      }[]
    }>
    __renderPage: (
      t: Template,
      pageIndex: number,
      opts?: { roles?: boolean; deco?: boolean },
    ) => Promise<void>
    /** the continuous stage at driver t, the planes laid out as Present does (slides-stage.md, 2.4) */
    __renderStage: (t: Template, driver: number, pageIndex?: number) => Promise<void>
    __measure: () => { id: string; kind: 'overflow' | 'wrapped' | 'offpage'; detail: string }[]
    __inkBoxes: () => Record<string, { box: Box; lines: Box[] }>
    __critique: (
      t: Template,
      opts?: { pages?: number[]; overlay?: boolean },
    ) => Promise<{ output: string; images: { base64: string; mime: string }[] }>
    __playPage: (
      t: Template,
      pageIndex: number,
    ) => Promise<{ auto: number; clicks: number[]; loops: number; camera: boolean }>
    __seek: (ms: number) => void
    __click: () => boolean
    __exportHtml: (
      t: Template,
      opts?: { responsive?: boolean; scheme?: ColorScheme },
    ) => Promise<{ kind: string; pages: string[]; names: string[] }>
    __settle: (
      t: Template,
      opts?: { quietMs?: number; rounds?: number },
    ) => Promise<{ pages: Page[]; rounds: number[] }>
    /** an HTML picture source sets it when it has drawn (tools/images/art.mjs) */
    __artReady?: boolean
  }
}
