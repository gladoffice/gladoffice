// SPDX-License-Identifier: Apache-2.0
/**
 * One file per label range (docs/spec/audio.md, More effects › Labels): each range label's
 * part of the mix, named by its place and text so the files sort in time order.
 */
import { numberedName } from '@gladoffice/platform/numbered-name'
import { mix } from './mix'
import type { AudioDoc, Channels } from './model'

interface LabelPart {
  /** "01 Intro" (`numberedName`) */
  name: string
  channels: Channels
}

/** the mix of each range label, in time order; point labels make no file */
export function labelParts(doc: AudioDoc): LabelPart[] {
  const ranges = doc.labels.filter((l) => l.end > l.at)
  return ranges.map((label, i) => ({
    name: numberedName(i, ranges.length, label.text, 'Label'),
    channels: mix(doc, label.at, label.end),
  }))
}
