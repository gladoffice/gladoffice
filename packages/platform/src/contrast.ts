// SPDX-License-Identifier: Apache-2.0
type Channels = readonly [red: number, green: number, blue: number]

/** WCAG relative luminance of a colour's 0-255 channels */
export function relativeLuminance(channels: Channels): number {
  const [r, g, b] = channels.map((value) => {
    const s = value / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio of two colours, 1 to 21 */
export function contrastRatio(a: Channels, b: Channels): number {
  const [one, two] = [relativeLuminance(a), relativeLuminance(b)]
  return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05)
}

/** What a text needs to be read easily: 3:1 is enough from 18 pt, or 14 pt bold; 4.5:1 below. */
export const contrastNeeded = (points: number, bold: boolean): number =>
  points >= 18 || (bold && points >= 14) ? 3 : 4.5
