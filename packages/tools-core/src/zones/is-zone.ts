// SPDX-License-Identifier: Apache-2.0
/** Whether this runtime knows the zone. */
export function isZone(zone: string): boolean {
  try {
    return !!new Intl.DateTimeFormat('en', { timeZone: zone })
  } catch {
    return false
  }
}
