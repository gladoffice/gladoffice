// SPDX-License-Identifier: Apache-2.0
// The .deb package's version (docs/spec/desktop.md, Apt repository): Debian's convention
// for pre-releases, `~`, which sorts before anything, so 1.0.0-alpha.1 is packaged as
// 1.0.0~alpha.1 and apt ranks it below 1.0.0. The app, the tag and latest.json keep the
// semantic version (owner decision, 2026-11-17).

/**
 * The Debian version of a semantic version: the pre-release's `-` becomes `~` (a later `-`
 * inside the pre-release becomes `.`, since dpkg reads the last `-` as the Debian revision),
 * and build metadata stays after a `+`. 1.0.0-alpha.1 -> 1.0.0~alpha.1; 1.0.0 -> 1.0.0.
 * @param {string} version
 * @returns {string}
 */
export function debianVersion(version) {
  const match = /^(\d+\.\d+\.\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/.exec(version)
  if (!match) throw new Error(`${version} is not a semantic version`)
  const [, core, pre, build] = match
  return `${core}${pre ? `~${pre.replaceAll('-', '.')}` : ''}${build ? `+${build}` : ''}`
}

/** dpkg's order of one character in a non-digit run: `~` first, then the end, letters, others */
function order(char) {
  if (char === undefined) return 0
  if (char === '~') return -1
  if (/[A-Za-z]/.test(char)) return char.charCodeAt(0)
  return char.charCodeAt(0) + 256
}

/** dpkg's verrevcmp: alternating non-digit and digit runs */
function compareParts(a, b) {
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    let difference = 0
    while ((i < a.length && !/\d/.test(a[i])) || (j < b.length && !/\d/.test(b[j]))) {
      const x = order(/\d/.test(a[i] ?? '0') ? undefined : a[i])
      const y = order(/\d/.test(b[j] ?? '0') ? undefined : b[j])
      if (x !== y) return x - y
      i++
      j++
    }
    while (a[i] === '0') i++
    while (b[j] === '0') j++
    while (/\d/.test(a[i] ?? '') && /\d/.test(b[j] ?? '')) {
      if (!difference) difference = a.charCodeAt(i) - b.charCodeAt(j)
      i++
      j++
    }
    if (/\d/.test(a[i] ?? '')) return 1
    if (/\d/.test(b[j] ?? '')) return -1
    if (difference) return difference
  }
  return 0
}

/** [epoch, upstream, revision] of a Debian version */
function split(version) {
  const colon = version.indexOf(':')
  const epoch = colon >= 0 ? Number(version.slice(0, colon)) : 0
  const rest = colon >= 0 ? version.slice(colon + 1) : version
  const dash = rest.lastIndexOf('-')
  return dash >= 0 ? [epoch, rest.slice(0, dash), rest.slice(dash + 1)] : [epoch, rest, '']
}

/**
 * Compares two Debian versions as `dpkg --compare-versions` does: below zero when `a` is
 * older than `b`.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function compareDebianVersions(a, b) {
  const [ea, ua, ra] = split(a)
  const [eb, ub, rb] = split(b)
  return ea - eb || compareParts(ua, ub) || compareParts(ra, rb)
}
