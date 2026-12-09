// SPDX-License-Identifier: MIT
/** A website footer's credit (docs/spec/template-semantics.md, Footer credit). */

export const CREDIT_URL = 'https://gladoffice.com/'

/**
 * Whether a text is a website footer's credit: one phrase for every template, translated
 * once and filled in by tools/footer-credit.mjs, so it is never a job item or stale, and
 * its English never sways a template's detected language.
 */
export const isFooterCredit = (el) =>
  el.type === 'text' && el.link?.url === CREDIT_URL && String(el.id).startsWith('footer-credit')
