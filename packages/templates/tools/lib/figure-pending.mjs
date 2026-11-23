// SPDX-License-Identifier: MIT
// The templates whose figures Dot is re-casting (owner, 2026-11-22, SW2): the figure round's
// checks (figure order, level cameras, ground contact; docs/spec/svg-asset-library.md, 13)
// report their hits but neither refuse nor change them until the fixed versions are imported.
// Remove an id when its re-cast lands and the checks pass on it.
export const FIGURE_PENDING = new Set([
  'mobile-video-why-a-straw-looks-bent-g35207',
  'video-how-your-immune-system-fights-a-cold-g35367',
  'video-childrens-ward-appeal-year-g35253',
  'story-match-day-saturday-3pm-g35327',
  'video-sam-turns-50-g35304',
  'video-food-bank-year-48000-meals-g35269',
  'video-its-ok-to-talk-g35251',
  'video-welcome-to-day-one-g35352',
  'video-year-end-thank-you-g35357',
])
