// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'बैकग्राउंड हटाएँ',
  method: 'तरीका',
  oneClick: 'एक क्लिक में हटाएँ',
  byColor: 'रंग के अनुसार',
  original: 'मूल',
  result: 'परिणाम',
  firstUse: 'सिर्फ़ एक बार लगभग {size} डाउनलोड होगा',
  downloading: 'डाउनलोड हो रहा है… {percent}%',
  finding: 'मुख्य ऑब्जेक्ट खोजा जा रहा है…',
  failed: 'इस डिवाइस पर “एक क्लिक में हटाएँ” काम नहीं करता। “रंग के अनुसार” आज़माएँ।',
  cannotChange: 'इस इमेज को यहाँ बदला नहीं जा सकता।',
  colorToRemove: 'हटाने वाला रंग',
  clickColor: 'हटाने के लिए रंग पर क्लिक करें',
  tolerance: 'सहनशीलता',
  fromEdges: 'केवल वहाँ जहाँ यह किनारों को छूता है',
  apply: 'लागू करें',
  cancel: 'रद्द करें',
  close: 'बंद करें',
} satisfies Record<keyof typeof en, string>
