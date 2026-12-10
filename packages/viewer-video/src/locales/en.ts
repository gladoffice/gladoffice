// SPDX-License-Identifier: Apache-2.0
// The video viewer's strings (docs/spec/viewers.md, Video); English is the source and
// defines the key set.
export const en = {
  video: 'Video',
  play: 'Play',
  pause: 'Pause',
  frameBack: 'Previous frame',
  frameForward: 'Next frame',
  position: 'Position',
  speed: 'Speed',
  volume: 'Volume',
  mute: 'Mute',
  unmute: 'Unmute',
  fullScreen: 'Full screen',
  exitFullScreen: 'Exit full screen',
  markStart: 'Set start',
  markEnd: 'Set end',
  clearPart: 'Clear part',
  part: 'Part {start} – {end}',
  saveFrame: 'Save frame as PNG',
  editFrame: 'Edit frame in Image',
  cannotPlay: 'This video cannot be played in this browser',
  damaged: 'This file looks damaged or is not a video',
  noPicture: "This browser cannot show this video's picture; the sound still plays",
  noPictureSilent: "This browser cannot show this video's picture",
  saveFailed: 'This video could not be saved in this format',
  noSound: 'This browser cannot encode the sound for {format}: the saved video has no sound',
  scaledDown:
    'This browser cannot encode {format} at this video size: it was saved at {width} × {height}',
  opusSound:
    'The sound is Opus because this browser cannot encode AAC; some players and apps may not play it',
  // the Linux desktop app's install advice: the Export dialog's sentences (artboard's
  // dictionary), copied with their translations (docs/spec/desktop.md, Linux media)
  installAdvice:
    'To add MP4 (H.264 and AAC), run {command} in a terminal, then restart GladOffice.',
  installAdviceGeneric:
    'To add MP4 (H.264 and AAC), install your distribution’s GStreamer “bad” plugins, then restart GladOffice.',
}
