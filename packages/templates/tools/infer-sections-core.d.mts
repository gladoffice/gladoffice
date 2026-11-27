// SPDX-License-Identifier: MIT
// Types of the website template labelling rules and their reports.
export interface TemplateElement {
  id: string
  type: string
  role?: string
  section?: string
  deco?: string
  y?: number
  height?: number
  children?: TemplateElement[]
  autoLayout?: unknown
  scaleContent?: boolean
  text?: string
  paragraphs?: { runs: { text: string }[] }[]
  control?: string
  host?: string
  src?: string
  link?: { url?: string }
}

export interface TemplatePage {
  id: string
  name?: string
  role?: string
  stage?: unknown
  elements: TemplateElement[]
}

export interface WebsiteTemplate {
  id: string
  category: string
  height: number
  pages?: TemplatePage[]
}

export interface SectionEdit {
  page: number
  path?: number[]
  role: string
  section?: string
}

export interface PageAddress {
  t: string
  p: string
}

export interface BandAddress extends PageAddress {
  b: string
}

export interface Inference {
  edits: SectionEdit[]
  bandsKept: number
  bandsNewlyKinded: string[]
  featuresResplit: string[]
  disagreements: (BandAddress & { kept: string; suggested: string; conf: number })[]
  ambiguousBands: (BandAddress & { guesses: [string, string]; conf: number })[]
  pageRolesChanged: { from: string; to: string }[]
  ambiguousPages: (PageAddress & { role: string; guesses: string[] })[]
  stagePagesSkipped: PageAddress[]
}

export function inferSections(template: WebsiteTemplate): Inference
export function writeSections(text: string, edits: readonly SectionEdit[]): string
export function applySectionLabels(
  templates: ReadonlyMap<string, string>,
  rows: readonly unknown[],
): Map<string, string>
