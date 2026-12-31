// SPDX-License-Identifier: Apache-2.0
// Between the page /open, which has the link to the website, and the app (docs/spec/open-api.md, 3).

/** The random nonce, which only the two tabs know, is in the name; /open holds a lock of it too. */
export const openChannel = (nonce: string): string => `gladoffice-open-${nonce}`

/** the app's address that asks /open for its file */
export const sentAddress = (nonce: string): string => `#/sent/${nonce}`
export const sentRoute = (route: string): string | undefined =>
  /^sent\/([\da-f-]{36})$/.exec(route)?.[1]

/** what the app says */
export type FromApp = { type: 'want' } | { type: 'save'; id: string; file: File }
/** what /open says; without `site` the file came from an address and has no way back */
export type FromOpen =
  | { type: 'file'; file: File; site?: string }
  | { type: 'answer'; id: string; failure?: SendFailure }

export type SendFailure = 'closed' | 'refused' | 'silent'

/** an origin as the user reads it: https is what they expect, so only http is said */
export const siteName = (origin: string): string => origin.replace(/^https:\/\//, '')
