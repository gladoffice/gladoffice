// SPDX-License-Identifier: MIT
// Types for picture-alts.mjs (Node: the index build, the site build and the CLI).

export type AltReader = ((name: string, lang: string) => string | undefined) & { langs: string[] }
export function altText(sentence: string | undefined): string | undefined
export function altFiles(
  pictures: Record<string, { subjectSentence?: string }>,
  tables?: Record<string, Record<string, string>>,
  toTw?: (text: string) => string,
): { langs: string[]; files: Record<string, Record<string, string>> }
export function altReader(dir: string): AltReader
export function describeTemplate(
  template: { lang?: string; pages: { elements: unknown[] }[] },
  read: AltReader,
  families?: Record<string, { subsets: string[] }>,
): void
