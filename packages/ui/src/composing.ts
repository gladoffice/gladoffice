// SPDX-License-Identifier: Apache-2.0
/**
 * Whether a key belongs to an input method's composition (docs/spec/quality.md, Enter during
 * IME composition): its Enter picks a candidate and its Escape cancels the conversion. Safari
 * and older Chromium say so only with key code 229. An input event, which has no key code,
 * may be asked too.
 */
export const isComposing = (event: { isComposing?: boolean; keyCode?: number }): boolean =>
  event.isComposing || event.keyCode === 229
