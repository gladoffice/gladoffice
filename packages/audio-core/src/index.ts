// SPDX-License-Identifier: Apache-2.0
/**
 * @gladoffice/audio-core (docs/spec/audio.md): the audio document, its edits, the light
 * effects, the mix, WAV, peaks, resampling and the header sniffer. FLAC (`./flac`), noise
 * reduction (`./noise`) and tempo and pitch (`./stretch`) are subpaths, loaded on use.
 */
export * from './model'
export * from './effects'
export { mix, mixSteps } from './mix'
export { peaks, summarySteps } from './peaks'
export { remap, resample, resampleTo } from './resample'
export { flacSpeakers, noteSpeakers, speakersOf } from './speakers'
export { mp3Gapless, mp3Kbps, mp3Trim, sniffBits, sniffCodec, sniffRate } from './sniff'
export { isWav, readWav, readWavSteps, writeWav, type WavAudio } from './wav'
export { keepSourceMedia, sourceMediaOf, type SourceMedia } from './source-media'
