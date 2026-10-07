// SPDX-License-Identifier: Apache-2.0
/** A long serialization can outlive Chromium's transient picker permission. */
export function needsFreshSaveGesture(
  hasNativePicker: boolean,
  activation: { isActive: boolean } | undefined,
): boolean {
  return hasNativePicker && activation?.isActive === false
}
