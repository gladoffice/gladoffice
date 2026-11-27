// SPDX-License-Identifier: MIT

export type AltElement = {
  id: string
  type: string
  x: number
  y: number
  width: number
  height: number
  role?: string
  deco?: string
  hidden?: boolean
  text?: string
  src?: string
  alt?: string
  link?: { page?: string; url?: string }
  children?: AltElement[]
}

export type AltTemplate = {
  id: string
  category: string
  lang?: string
  pages: { id: string; name?: string; elements: AltElement[] }[]
}

export type AltInput = {
  t: string
  p: string
  e: string
  lang: string
  prompt: string | null
  heading: string | null
  caption: string | null
  link: string | null
}

export type AltPreparation = {
  shards: AltInput[][]
  noPrompt: AltInput[]
  languages: string[]
  total: number
  withPrompt: number
}

export function prepareAltTexts(
  templates: Iterable<AltTemplate>,
  options: {
    manifest: Record<string, { prompt?: string }>
    families?: Record<string, { subsets: string[] }>
    size?: number
  },
): AltPreparation

export function applyAltTexts(
  sources: ReadonlyMap<string, string>,
  rows: readonly unknown[],
): Map<string, string>
