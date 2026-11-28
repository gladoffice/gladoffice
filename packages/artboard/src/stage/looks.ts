// SPDX-License-Identifier: Apache-2.0
// The stage kinds as looks of the gallery's Looks filter (docs/spec/shell.md, Home › Templates ›
// Gallery filters › Looks): derived from a template's stage when the catalogue is indexed,
// never tagged by hand. Plain TypeScript with no imports, so the index script runs it too.

/** the look of the templates whose stage is of this kind (`stage-strip`, `stage-model`…) */
export const stageLookId = (kind: string) => `stage-${kind}`

interface HasStage {
  stage?: { kind: string }
}

/**
 * The looks a template's stage gives it: one per kind among its document's and its pages'
 * stages, in the order met; none for a template without a stage.
 */
export function stageLooks(template: HasStage & { pages: HasStage[] }): string[] {
  const kinds = new Set<string>()
  for (const { stage } of [template, ...template.pages]) if (stage) kinds.add(stage.kind)
  return [...kinds].map(stageLookId)
}
