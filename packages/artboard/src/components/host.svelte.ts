// SPDX-License-Identifier: Apache-2.0

/**
 * What the host page decides for every artboard surface (the editor and the gallery
 * components): the chrome theme. The language lives in `i18n/locale.svelte.ts`.
 */
export const host = $state({ theme: 'light' as 'light' | 'dark' })

/** Switch the chrome theme of every mounted artboard surface. Document content never changes. */
export function setTheme(theme: 'light' | 'dark'): void {
  host.theme = theme
}
