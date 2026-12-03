// SPDX-License-Identifier: Apache-2.0
export const round = (x: number, digits = 3) => {
  const k = 10 ** digits
  return Math.round(x * k) / k
}
export const dbOf = (x: number) => (x > 0 ? round(20 * Math.log10(x), 1) : null)
