// SPDX-License-Identifier: Apache-2.0
// Types for sites.mjs (plain JavaScript, run by Node and bundled by the shell).

export function fontSite(slug: string): number
export const NEW_FONT_SITE: number
export function newFontSlug(slug: string, site?: number): string
export function fontSiteBase(bases: readonly string[], slug: string): string
export function withFontSites(text: string, token: string, bases: readonly string[]): string
