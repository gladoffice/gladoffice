// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  needsPassword:
    'यह फ़ाइल पासवर्ड से सुरक्षित है। पहले इसे Office में बिना पासवर्ड के सहेजें, फिर यहाँ खोलें।',
  converterOffline:
    'इस फ़ॉर्मेट के लिए दस्तावेज़ कनवर्टर चाहिए, जो अभी इस डिवाइस पर नहीं है। उसे डाउनलोड करने के लिए एक बार इंटरनेट से कनेक्ट करें, फिर दोबारा कोशिश करें।',
  encryptionUnsupported:
    'इस फ़ाइल में ऐसा एन्क्रिप्शन है जिसे GladOffice नहीं खोल सकता। पहले इसे Office में बिना पासवर्ड के सहेजें।',
  encryptedDamaged: 'पासवर्ड से सुरक्षित यह फ़ाइल खराब है।',
  savedWithoutPassword:
    '{format} फ़ाइल बिना पासवर्ड के सहेजी गई: सिर्फ़ Word, Excel और PowerPoint फ़ाइलों में ही पासवर्ड बना रह सकता है।',
  textInPdfPicture:
    'PDF में खोज और कॉपी करने पर यह टेक्स्ट नहीं मिलता, क्योंकि यह पृष्ठ की छवि का हिस्सा है: {texts}',
} satisfies Record<keyof typeof en, string>
