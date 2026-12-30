// SPDX-License-Identifier: Apache-2.0
import { rectHeight, rectWidth, type Rect } from '../geometry'

/** One inch: a button larger both ways covers a picture or a part of the page, and is no mark. */
const LARGE_TICK_MAX_PT = 72

/** Whether a button past upstream's size still is one a person ticks: viewers draw its mark. */
export const isLargeTick = (box: Rect): boolean =>
  Math.min(rectWidth(box), rectHeight(box)) <= LARGE_TICK_MAX_PT
