// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'दिए गए कोण से घुमाएँ',
  rotateAngleField: 'कोण',
  rotateAngleHint:
    'धनात्मक मान पर घड़ी की सुइयों की दिशा में घुमाव होगा, ऋणात्मक मान पर उलटी दिशा में।',
  transform: 'रूपांतरित करें',
  adjustments: 'समायोजन',
  imageRotation: 'इमेज घुमाना',
  ocrMenu: 'टेक्स्ट पहचानें (OCR)',
  ocrTitle: 'टेक्स्ट पहचानें',
  ocrLanguage: 'भाषा',
  ocrArea: 'क्षेत्र',
  ocrAreaSelection: 'चुना हुआ क्षेत्र',
  ocrAreaWhole: 'पूरा चित्र',
  ocrRecognise: 'पहचानें',
  ocrRecognising: 'टेक्स्ट की पहचान हो रही है… {percent}',
  ocrResult: 'पहचाना गया टेक्स्ट',
  ocrNothing: 'कोई टेक्स्ट नहीं मिला।',
  ocrFailed: 'टेक्स्ट पहचाना नहीं जा सका। कनेक्शन जाँचें और फिर कोशिश करें।',
  ocrCopied: 'कॉपी किया गया',
  ocrAddLayers: 'टेक्स्ट की परतों के रूप में जोड़ें',
  aiFill: 'AI',
  aiFillHint:
    'AI मॉडल से किसी वस्तु या दाग़ को हटाएँ। पहली बार इस्तेमाल करने पर मॉडल डाउनलोड होगा (लगभग 14 MB)।',
  aiFillHintInApp: 'AI मॉडल से किसी वस्तु या दाग़ को हटाएँ।',
  searchCommands: 'कमांड खोजें',
  regions: 'ऊपरी बार और एडिटर के बीच जाएँ',
  fontOnDevice: 'इस डिवाइस पर',
  fontGladOffice: 'GladOffice फ़ॉन्ट',
  fontInDocument: 'इस दस्तावेज़ में',
  fontShowAll: 'इस डिवाइस के सभी फ़ॉन्ट दिखाएँ',
  fontUnavailable: 'इस डिवाइस पर उपलब्ध नहीं',
  fontSearch: '{count} फ़ॉन्ट में खोजें…',
  fontNoMatch: 'कोई फ़ॉन्ट मेल नहीं खाता',
} satisfies Record<keyof typeof en, string>
