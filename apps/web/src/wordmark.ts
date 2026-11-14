// SPDX-License-Identifier: Apache-2.0
// The name GladOffice drawn like the logo's wordmark in running text (docs/spec/shell.md,
// Brand wordmark): "Glad" bold, "Office" not, styled by packages/ui/src/wordmark.css. A string that shows
// it has the placeholder {brand} where the name goes, in every language.

export const BRAND = 'GladOffice'
export const BRAND_TOKEN = '{brand}'

/** the wordmark's markup; BrandText.svelte renders the same */
export const WORDMARK_HTML =
  '<span class="gladoffice-wordmark" translate="no"><span class="gladoffice-wordmark-glad">Glad</span>Office</span>'

/** the string with its {brand} filled with the plain name: titles, accessible names */
export const brandText = (text: string) => text.replaceAll(BRAND_TOKEN, BRAND)

/** HTML (already escaped) with its {brand} drawn as the wordmark */
export const brandHtml = (html: string) => html.replaceAll(BRAND_TOKEN, WORDMARK_HTML)
