// SPDX-License-Identifier: Apache-2.0
/**
 * Fixed card shapes by category (docs/spec/shell.md, Card shapes): a phone screen is 9:16
 * and a website 16:10, on Home and in the gallery; the render shows the top of page 1.
 */
export const CARD_SHAPES: Record<string, { ratio: number; css: string }> = {
  'mobile-app': { ratio: 9 / 16, css: '9 / 16' },
  website: { ratio: 16 / 10, css: '16 / 10' },
}

/** the height of Home's row of cards, in px */
export const ROW_HEIGHT = 168

/** a row's card: within 0.6–2.2, so a long page shows its top and a banner stays short */
export const rowCardRatio = (meta: { category: string; width: number; height: number }): number =>
  CARD_SHAPES[meta.category]?.ratio ?? Math.min(2.2, Math.max(0.6, meta.width / meta.height))
