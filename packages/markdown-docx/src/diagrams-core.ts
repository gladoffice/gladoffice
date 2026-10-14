// SPDX-License-Identifier: Apache-2.0
// What the Word mapping knows of diagrams, without their renderers (./diagrams), so
// Node hosts such as the CLI never bundle Mermaid.
import type { NewImage } from '@gladoffice/docx-engine'

export const DIAGRAM_LANGS = ['mermaid', 'wavedrom'] as const
export type DiagramLang = (typeof DIAGRAM_LANGS)[number]
export interface DiagramBlock {
  lang: DiagramLang
  source: string
}
/** A diagram as a Word picture (PNG with the SVG beside it), or null to keep its source. */
export type DiagramRenderer = (block: DiagramBlock) => Promise<NewImage | null>

export const isDiagramLang = (lang: unknown): lang is DiagramLang =>
  typeof lang === 'string' && (DIAGRAM_LANGS as readonly string[]).includes(lang.trim())
