// SPDX-License-Identifier: Apache-2.0
export { mountEditor } from './mount.svelte'
// From the entry, so another editor's pane loads Code & Text's own chunk and CodeMirror is
// never split out of it into a request of its own (AGENTS.md, pitfall 9)
export { default as CodeField } from './CodeField.svelte'
