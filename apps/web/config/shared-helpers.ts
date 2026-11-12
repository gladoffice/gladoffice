// SPDX-License-Identifier: Apache-2.0

/**
 * Small shared modules that the shell and every first open load, kept in the `svelte` chunk
 * instead of a tiny chunk of their own (docs/spec/quality.md, Budgets): the gentle scroll,
 * the yield to the main thread and the Trusted Types policy (`svelte-html`). Each has no
 * imports, so it takes nothing else into that chunk.
 */
export const sharedHelpers =
  /\/packages\/(?:ui\/src\/scroll-into-view|platform\/src\/(?:yield-to-main|trusted-types))\.ts$/
