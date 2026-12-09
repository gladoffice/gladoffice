// SPDX-License-Identifier: MIT
// Types for footer-credit-core.mjs.
export const CREDIT_URL: string
export function isFooterCredit(el: {
  type?: string
  id?: string
  link?: { url?: string }
  [k: string]: unknown
}): boolean
