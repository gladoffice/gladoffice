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

/**
 * The picture site new pictures and their thumbnails go to (2026-11-19: `img0` is full and
 * closed, `img1` takes no new batch). Raise it when this site nears 20,000 files.
 */
export const NEW_PICTURE_SITE = 2

/**
 * The site of the thumbnails only the desktop app's offline copy uses, `img3`, whatever their
 * pictures' sites, which have no room for them (docs/spec/desktop.md, Offline mode). It takes no
 * pictures: after `img2` they go to `img4`.
 */
export const OFFLINE_THUMB_SITE = 3

/**
 * `name` as a new picture's name: on `NEW_PICTURE_SITE` (`img2-<name>`) unless it already
 * names that site or a later one. A name prefixed for a closed site (`img1-…`) gets the new
 * prefix in place of the old one.
 * @param {string} name
 * @param {number} [site]
 * @returns {string}
 */
export function newPictureName(name, site = NEW_PICTURE_SITE) {
  if (pictureSite(name) >= site) return name
  return `img${site}-${name.replace(/^img[1-9]\d*-/, '')}`
}
