// SPDX-License-Identifier: Apache-2.0
// The /help/formats filter's matching (docs/spec/help-site.md, Page templates › Index pages):
// plain JavaScript, because the page inlines `formatMatches` into its script as text and the
// build and the tests import the same function.

/**
 * A format's search text: its extension, the other spellings, its full name and its category's
 * name, lower-case, one space between words.
 * @param {{ ext: string, aliases: string[], name: string, category: string }} f
 */
export const formatSearchText = (f) =>
  [f.ext, ...f.aliases, f.name, f.category].join(' ').toLowerCase().replace(/\s+/g, ' ')

/**
 * Whether a format's search text holds every word of the query (case and a leading dot
 * ignored); an empty query matches everything.
 * @param {string} text
 * @param {string} query
 */
export function formatMatches(text, query) {
  var words = query.toLowerCase().split(/\s+/)
  for (var i = 0; i < words.length; i++) {
    var word = words[i].replace(/^\./, '')
    if (word && text.indexOf(word) < 0) return false
  }
  return true
}
