// SPDX-License-Identifier: Apache-2.0
/**
 * The width a family draws at `stretch` percent, given its `wdth` axis: browsers keep to
 * the axis's range and never make up a width. Plain JavaScript without imports, as the
 * template validator (Node) takes it too.
 */
export const drawnWidth = (axis, stretch = 100) =>
  axis ? Math.min(axis[1], Math.max(axis[0], stretch)) : 100
