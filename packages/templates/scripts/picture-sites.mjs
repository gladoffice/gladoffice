// SPDX-License-Identifier: MIT
/**
 * Which picture site serves a template picture (docs/spec/architecture.md, Pictures
 * site). A name that starts with `img<N>-` (N ≥ 1) is on site N, `img<N>.gladoffice.com`;
 * every other name is on site 0, `img0`. The name carries the number, so adding a site
 * never moves a picture: when site N is full, the picture tools name new pictures
 * `img<N+1>-…`.
 * @param {string} name a picture file name, as in `asset:<name>`
 * @returns {number}
 */
export function pictureSite(name) {
  const match = /^img([1-9]\d*)-/.exec(name)
  return match ? Number(match[1]) : 0
}
