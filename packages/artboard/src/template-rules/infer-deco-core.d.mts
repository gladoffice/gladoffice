// SPDX-License-Identifier: Apache-2.0
// Types for infer-deco-core.mjs (plain JavaScript, run by Node and bundled by the editor).

export type InferredDecoKind =
  | 'ground'
  | 'accent'
  | 'card'
  | 'divider'
  | 'border'
  | 'ornament-line'
  | 'connector'
  | 'ornament'
  | 'texture'

export interface DecoProposal {
  /** absent: content, or nothing fits (the reason says which) */
  deco?: InferredDecoKind
  ornamentKind?: 'corner' | 'divider' | 'sticker' | 'edge' | 'frame'
  /** 0–1; DECO_CONFIDENT or more is written without review */
  confidence: number
  reason: string
}

export interface DecoContext {
  width: number
  height: number
  /** what the manifest says about an `asset:` picture */
  asset?: (src: string) => { kind?: string; prompt?: string; description?: string } | undefined
}

export const DECO_CONFIDENT: number

export function inferDeco(
  page: { elements: unknown[]; height?: number },
  ctx: DecoContext,
): Map<string, DecoProposal>

export function inferTemplateDeco(
  t: { width: number; height: number; pages: { elements: unknown[]; height?: number }[] },
  asset?: DecoContext['asset'],
): { index: number; elements: Map<string, DecoProposal> }[]
