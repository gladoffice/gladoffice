// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  video: 'वीडियो',
  play: 'चलाएँ',
  pause: 'रोकें',
  frameBack: 'पिछला फ़्रेम',
  frameForward: 'अगला फ़्रेम',
  position: 'स्थिति',
  speed: 'गति',
  volume: 'वॉल्यूम',
  mute: 'म्यूट करें',
  unmute: 'अनम्यूट करें',
  fullScreen: 'पूर्ण स्क्रीन',
  exitFullScreen: 'पूर्ण स्क्रीन से बाहर निकलें',
  markStart: 'आरंभ तय करें',
  markEnd: 'समाप्ति तय करें',
  clearPart: 'भाग साफ़ करें',
  part: 'भाग {start} – {end}',
  saveFrame: 'फ़्रेम को PNG के रूप में सहेजें',
  editFrame: 'फ़्रेम को चित्र में संपादित करें',
  cannotPlay: 'यह वीडियो इस ब्राउज़र में नहीं चलाया जा सकता',
  saveFailed: 'यह वीडियो इस फ़ॉर्मैट में सहेजा नहीं जा सका',
  noSound: 'This browser cannot encode the sound for {format}: the saved video has no sound',
  scaledDown:
    'This browser cannot encode {format} at this video size: it was saved at {width} × {height}',
} satisfies Record<keyof typeof en, string>
