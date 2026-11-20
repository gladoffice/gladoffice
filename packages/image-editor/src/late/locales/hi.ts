// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'दिए गए कोण से घुमाएँ',
  rotateAngleField: 'कोण',
  rotateAngleHint:
    'धनात्मक मान पर घड़ी की सुइयों की दिशा में घुमाव होगा, ऋणात्मक मान पर उलटी दिशा में।',
  transform: 'रूपांतरित करें',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
  transformHint: 'कोने को खींचकर विकृत करें, Shift+खींचकर स्केल करें, अंदर खींचकर ले जाएँ',
  textHint: 'टेक्स्ट लिखें, फिर Ctrl+Enter दबाएँ या बाहर क्लिक करें',
  copyPressKeys: 'यहाँ क्लिपबोर्ड में नहीं लिखा जा सकता। इसके बजाय {keys} दबाएँ।',
  removingBackground: 'बैकग्राउंड हटाया जा रहा है…',
  magneticHint: 'शुरू करने के लिए क्लिक करें, किनारे के साथ चलें, बंद करने के लिए डबल-क्लिक करें या Enter दबाएँ',
  penHint: 'बिंदु जोड़ने के लिए क्लिक करें, चिकने बिंदुओं के लिए खींचें; बंद करने के लिए पहले बिंदु पर क्लिक करें',
  warpHint: 'इमेज मोड़ने के लिए बिंदु खींचें; Enter लागू करता है, Esc रद्द करता है',
  sampleAllLayers: 'सभी लेयर से नमूना लें',
  swapSides: 'चौड़ाई और ऊँचाई बदलें',
  foregroundToTransparent: 'फ़ोरग्राउंड से पारदर्शी',
  batchFailed: 'इमेज निर्यात नहीं की जा सकीं: {error}',
  batchProgress: '{total} में से {current}',
} satisfies Record<keyof typeof en, string>
