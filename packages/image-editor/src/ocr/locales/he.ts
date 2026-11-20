// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  ocrMenu: 'זיהוי טקסט (OCR)',
  ocrTitle: 'זיהוי טקסט',
  ocrLanguage: 'שפה',
  ocrArea: 'אזור',
  ocrAreaSelection: 'אזור נבחר',
  ocrAreaWhole: 'כל התמונה',
  ocrRecognise: 'זיהוי',
  ocrRecognising: 'מזהה טקסט… {percent}',
  ocrResult: 'הטקסט שזוהה',
  ocrNothing: 'לא נמצא טקסט.',
  ocrFailed: 'זיהוי הטקסט נכשל. יש לבדוק את החיבור ולנסות שוב.',
  ocrCopied: 'הועתק',
  ocrAddLayers: 'הוספה כשכבות טקסט',
} satisfies Record<keyof typeof en, string>
