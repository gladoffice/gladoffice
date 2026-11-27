// SPDX-License-Identifier: Apache-2.0
/**
 * One file per label range (docs/spec/audio.md, More effects › Labels): each range label's
 * part of the mix, named by its place and text so the files sort in time order.
 */
import { mix } from './mix'
import type { AudioDoc, Channels } from './model'

interface LabelPart {
  /** "01 Intro": the place, two digits or more, then the text made safe for a file name */
  name: string
  channels: Channels
}

/** the text without the characters file systems refuse, at most 80 characters */
const safe = (text: string) =>
  text
    // eslint-disable-next-line no-control-regex -- strip control characters from file names
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'Label'

/** the mix of each range label, in time order; point labels make no file */
export function labelParts(doc: AudioDoc): LabelPart[] {
  const ranges = doc.labels.filter((l) => l.end > l.at)
  const digits = Math.max(2, String(ranges.length).length)
  return ranges.map((label, i) => ({
    name: `${String(i + 1).padStart(digits, '0')} ${safe(label.text)}`,
    channels: mix(doc, label.at, label.end),
  }))
}
