// SPDX-License-Identifier: Apache-2.0
// The default order of the styles (docs/spec/styles-site.md, Browsing the styles; owner
// decision, 2026-11-02): by their number of templates, most first; ties by id, A to Z. Home,
// its family view and the sub-category pages list them so, in every language. No imports, so
// the build's Node scripts load it as it is.

export function orderStyles<T extends { id: string; templates: readonly unknown[] }>(
  styles: readonly T[],
): T[] {
  return [...styles].sort(
    (a, b) => b.templates.length - a.templates.length || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  )
}
