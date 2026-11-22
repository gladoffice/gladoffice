// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'סיבוב בזווית מותאמת אישית',
  rotateAngleField: 'זווית',
  rotateAngleHint: 'ערך חיובי: עם כיוון השעון. ערך שלילי: נגד כיוון השעון.',
  transform: 'שינוי צורה',
  adjustments: 'התאמות',
  imageRotation: 'סיבוב תמונה',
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
  aiFill: 'AI',
  aiFillHint: 'הסרת אובייקט או פגם בתמונה באמצעות מודל AI. המודל יורד בשימוש הראשון (כ־14 MB).',
  aiFillHintInApp: 'הסרת אובייקט או פגם בתמונה באמצעות מודל AI.',
  searchCommands: 'חיפוש פקודות',
  regions: 'Move between the top bar and the editor',
} satisfies Record<keyof typeof en, string>
