// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  drawing: 'ड्रॉइंग',
  fit: 'फ़िट',
  zoomIn: 'ज़ूम इन',
  zoomOut: 'ज़ूम आउट',
  layers: 'लेयर',
  lightGround: 'हल्की पृष्ठभूमि',
  darkGround: 'गहरी पृष्ठभूमि',
  errorTooLarge: 'यह ड्रॉइंग दिखाने के लिए बहुत बड़ी है',
  errorUnreadable: 'यह फ़ाइल GladOffice द्वारा पढ़ी जा सकने वाली DXF ड्रॉइंग नहीं है',
  saveFailed: 'यह ड्रॉइंग इस फ़ॉर्मैट में सहेजी नहीं जा सकी',
  pdfTextLeftOut:
    'कुछ टेक्स्ट में ऐसे वर्ण हैं जिन्हें PDF फ़ॉन्ट नहीं लिख सकता, इसलिए उसे छोड़ दिया गया',
} satisfies Record<keyof typeof en, string>
