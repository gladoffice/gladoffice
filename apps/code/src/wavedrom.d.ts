// SPDX-License-Identifier: Apache-2.0
// The parts of WaveDrom (no types of its own) the Markdown preview draws with.
// `wavedrom/render-any` is an alias (apps/web/vite.config.ts): the package root also
// bundles an eval-based source parser the preview never uses.
declare module 'wavedrom/render-any' {
  export default function renderAny(
    index: number,
    source: object,
    skin: unknown,
  ): [string, ...unknown[]]
}
declare module 'wavedrom/skins/default.js' {
  const skin: unknown
  export default skin
}
declare module 'onml/stringify.js' {
  export default function stringify(tree: unknown): string
}
