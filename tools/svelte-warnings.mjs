// SPDX-License-Identifier: Apache-2.0

/**
 * Svelte 5.62 began to warn about syntax that still works: `use:`, `class:` and `{@const}`. Our
 * components use it about a thousand times (TODO.md, Svelte's deprecated syntax), and the
 * typechecks fail on any warning. Every svelte.config names this filter, so svelte-check, Vite
 * and Astro leave out these three and no other.
 */
const LATER = new Set(['action_deprecated', 'class_directive_deprecated', 'const_tag_deprecated'])

/** @param {{ code: string }} warning */
export const warningFilter = (warning) => !LATER.has(warning.code)
