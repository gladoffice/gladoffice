// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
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
} satisfies Record<keyof typeof en, string>
