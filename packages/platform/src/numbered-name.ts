// SPDX-License-Identifier: Apache-2.0
/**
 * File names for the parts of one export (a sound's range labels, a song's stems): "01 Intro",
 * the place with two digits or more, so the files sort in order and two parts of one name stay
 * two files; then the text without the characters file systems refuse, at most 80 characters.
 */
export function numberedName(index: number, count: number, text: string, fallback: string): string {
  const safe =
    [
      ...text
        // eslint-disable-next-line no-control-regex -- strip control characters from file names
        .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    ]
      .slice(0, 80)
      .join('') || fallback
  return `${String(index + 1).padStart(Math.max(2, String(count).length), '0')} ${safe}`
}
