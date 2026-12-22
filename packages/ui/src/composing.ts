// SPDX-License-Identifier: Apache-2.0
/**
 * Whether a key belongs to an input method's composition (docs/spec/quality.md, Enter during
 * IME composition): its Enter picks a candidate and its Escape cancels the conversion. Safari
 * and older Chromium say so only with key code 229.
 */
export const isComposing = (event: KeyboardEvent): boolean =>
  event.isComposing || event.keyCode === 229
