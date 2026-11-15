// SPDX-License-Identifier: MIT
// Types for detect-lang.mjs (plain JavaScript, run by Node and bundled by the editors).

export { detectLanguage, documentLanguage } from '../../artboard/src/template-rules/detect-lang.mjs'
export function templateText(template: { pages: { elements: unknown[] }[] }): string
export function detectTemplateLanguage(
  template: { lang?: string; pages: { elements: unknown[] }[] },
  families: Record<string, { subsets: string[] }>,
): string
export function photoCount(template: { pages: { elements: unknown[] }[] }): number
export function imageCount(template: { pages: { elements: unknown[] }[] }): number
export function artworkKinds(
  template: { pages: { elements: unknown[] }[] },
  kindOf: (name: string) => string | undefined,
): Set<string>
export function pageKinds(template: { pages: { role?: string; elements: unknown[] }[] }): string[]
