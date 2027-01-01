// SPDX-License-Identifier: Apache-2.0
// When a node starts (docs/spec/music/editor.md, Progressive playback): filling its buffer can
// take a slow machine longer than the time it is scheduled ahead.

/** seconds between scheduling a node and its start, so it starts on its sample */
const SCHEDULE_AHEAD = 0.03

/** A little ahead, on a sample boundary of the context's clock, so later nodes join on it. */
export const soon = ({ currentTime, sampleRate }: AudioContext): number =>
  Math.ceil((currentTime + SCHEDULE_AHEAD) * sampleRate) / sampleRate

/**
 * Starts `node` at `when`. Past that it goes in where its sound is by now: a browser would play
 * it late from its first sample, into the node that follows.
 */
export function startOnTime(
  context: AudioContext,
  node: AudioBufferSourceNode,
  when: number,
  offset = 0,
): void {
  const late = Math.max(0, context.currentTime - when)
  node.start(when + late, offset + late)
}
