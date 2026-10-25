// SPDX-License-Identifier: Apache-2.0
import type { CodeStrings } from '../strings'

export default {
  wrap: 'पंक्तियाँ लपेटें',
  preview: 'पूर्वावलोकन',
  find: 'खोजें',
  syntax: 'सिंटैक्स',
  plainText: 'सादा पाठ',
  position: 'पंक्ति {line}, स्तंभ {col}',
  print: 'प्रिंट करें…',
  exportWord: 'Word के रूप में निर्यात करें…',
  checkSpelling: 'वर्तनी जाँचें',
  outline: 'रूपरेखा',
  noHeadings: 'अभी तक कोई शीर्षक नहीं',
  diagram: 'आरेख',
  previewOf: '{name} का पूर्वावलोकन',
  remoteNotLoaded: 'इस पूर्वावलोकन में अन्य वेबसाइटों की सामग्री लोड नहीं की जाती।',
  editorLabel: '{name} का टेक्स्ट',
  notText:
    '“{name}” UTF-8 या UTF-16 में कोई टेक्स्ट फ़ाइल नहीं है, इसलिए इसे यहाँ संपादित नहीं किया जा सकता।',
  copyErrorDetails: 'Copy error details',
  previewTooLarge: 'This file is too large to preview (the limit is {limit} MB).',
  previewTooComplex:
    'This file is too complex to preview: it nests too deeply or takes too long to read.',
} satisfies CodeStrings
