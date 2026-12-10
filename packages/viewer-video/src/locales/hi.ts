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
  editFrame: 'फ़्रेम को इमेज में संपादित करें',
  cannotPlay: 'यह वीडियो इस ब्राउज़र में नहीं चलाया जा सकता',
  damaged: 'लगता है कि यह फ़ाइल खराब है या वीडियो फ़ाइल नहीं है',
  noPicture: 'यह ब्राउज़र वीडियो के दृश्य नहीं दिखा सकता, लेकिन आवाज़ सुनाई देती रहेगी',
  noPictureSilent: 'यह ब्राउज़र वीडियो के दृश्य नहीं दिखा सकता',
  saveFailed: 'यह वीडियो इस फ़ॉर्मैट में सहेजा नहीं जा सका',
  noSound:
    'यह ब्राउज़र {format} के लिए ऑडियो एन्कोड नहीं कर सकता: सहेजे गए वीडियो में ऑडियो नहीं है',
  scaledDown:
    'यह ब्राउज़र इस वीडियो आकार पर {format} एन्कोड नहीं कर सकता: इसे {width} × {height} पर सहेजा गया',
  // English until translated
  opusSound:
    'इस ब्राउज़र में AAC एन्कोड नहीं हो सकता, इसलिए ऑडियो Opus में है। कुछ प्लेयर और ऐप शायद इसे न चला पाएँ',
  installAdvice:
    'MP4 (H.264 और AAC) का समर्थन जोड़ने के लिए टर्मिनल में {command} चलाएँ, फिर GladOffice दोबारा शुरू करें।',
  installAdviceGeneric:
    'MP4 (H.264 और AAC) का समर्थन जोड़ने के लिए अपने वितरण के GStreamer “Bad” प्लगइन इंस्टॉल करें, फिर GladOffice दोबारा शुरू करें।',
} satisfies Record<keyof typeof en, string>
