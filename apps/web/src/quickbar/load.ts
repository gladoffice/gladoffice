// SPDX-License-Identifier: Apache-2.0
// The quick bar's import, outside main.ts: Rollup counts every dynamic import of a module with a
// top-level await (main.ts has them) as awaited, and keeps an awaited import's modules out of the
// importer's chunks, which split the shell's chunks as a second entry did. From here, the bar's
// chunks import the shell's own instead (desktop-electron.md, The quick bar window).
export const loadQuickBar = () => import('./main')
