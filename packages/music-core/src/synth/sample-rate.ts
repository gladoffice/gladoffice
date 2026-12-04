// SPDX-License-Identifier: Apache-2.0
/**
 * The synthesizer's sample rate (docs/spec/music.md, Synthesizer). A module of its own, so the
 * player's audio context can read it without taking the renderer into the first open
 * (render.ts loads with the render Worker, or on use).
 */
export const SAMPLE_RATE = 44_100
