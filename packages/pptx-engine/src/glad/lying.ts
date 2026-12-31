// SPDX-License-Identifier: Apache-2.0

/**
 * Whether a shape turned by `rot` (60,000ths of a degree) lies nearer its side than upright.
 * PowerPoint stretches the upright box round such a member of a group, so its own width
 * grows with the group's height. Opening, ungrouping and saving all have to ask this.
 */
export function liesOnItsSide(rot: number): boolean {
  const deg = (((rot / 60000) % 180) + 180) % 180
  return deg >= 45 && deg < 135
}
