// SPDX-License-Identifier: MIT
// The templates whose figures Dot is re-casting (owner, 2026-11-22, SW2): the figure round's
// checks (figure order, level cameras, ground contact; docs/spec/svg-asset-library.md, 13)
// report their hits but neither refuse nor change them until the fixed versions are imported.
// Remove an id when its re-cast lands and the checks pass on it.
export const FIGURE_PENDING = new Set([
  'video-how-your-immune-system-fights-a-cold-g35367', // back at Dot for a second fix round
  'story-match-day-saturday-3pm-g35327', // back at Dot for a second fix round
  // imported; figure-check --write cannot reorder figure s5c0 (28 px left out of order)
  'video-sam-turns-50-g35304',
])
