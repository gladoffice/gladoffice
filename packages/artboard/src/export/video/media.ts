// SPDX-License-Identifier: Apache-2.0
// The parts of Mediabunny (MPL-2.0, unmodified) the video export uses, named so the bundle
// keeps only them: the MP4 and WebM writers with WebCodecs encoding (pictures and sound),
// and the readers for the clips a page plays (mp4, webm, mov) and the sounds it takes
// (mp3, wav, ogg; media/probe.ts), and the custom encoder base for the desktop app's
// OpenH264 (openh264.ts). Loaded on demand.
export {
  AudioSample,
  AudioSampleSource,
  BlobSource,
  BufferTarget,
  CanvasSink,
  CustomVideoEncoder,
  EncodedPacket,
  Input,
  MATROSKA,
  MP3,
  MP4,
  OGG,
  Mp4OutputFormat,
  Output,
  QTFF,
  QUALITY_HIGH,
  QUALITY_MEDIUM,
  QUALITY_VERY_HIGH,
  VideoSample,
  VideoSampleSource,
  WAVE,
  WEBM,
  WebMOutputFormat,
  canEncodeAudio,
  canEncodeVideo,
  registerEncoder,
} from 'mediabunny'
