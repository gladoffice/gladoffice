// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  sections: 'फ़ॉन्ट दृश्य',
  info: 'जानकारी',
  sample: 'नमूना',
  glyphs: 'ग्लिफ़',
  family: 'फ़ैमिली',
  style: 'शैली',
  version: 'संस्करण',
  designer: 'डिज़ाइनर',
  license: 'लाइसेंस',
  glyphCount: 'ग्लिफ़',
  unitsPerEm: 'प्रति em इकाइयाँ',
  scripts: 'लिपियाँ',
  axes: 'वेरिएबल अक्ष',
  sampleText: 'नमूना टेक्स्ट',
  sampleDefault: 'ऊँचे पहाड़ों पर चमकती धूप में तेज़ हवा चल रही है',
  noGlyphs: 'यह फ़ॉन्ट किसी वर्ण से मेल नहीं खाता।',
  copied: '{char} कॉपी किया गया',
  unknown: 'यह फ़ाइल ऐसा फ़ॉन्ट नहीं है जिसे GladOffice पढ़ सके।',
  collection: 'फ़ॉन्ट संग्रह समर्थित नहीं हैं।',
  corrupt: 'फ़ॉन्ट क्षतिग्रस्त है और पढ़ा नहीं जा सकता।',
} satisfies Record<keyof typeof en, string>
