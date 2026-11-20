// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'סיבוב בזווית מותאמת אישית',
  rotateAngleField: 'זווית',
  rotateAngleHint: 'ערך חיובי: עם כיוון השעון. ערך שלילי: נגד כיוון השעון.',
  transform: 'שינוי צורה',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
  transformHint: 'גרור פינה לעיוות, Shift+גרירה לשינוי קנה מידה, גרור פנימה להזזה',
  textHint: 'הקלד ולחץ על Ctrl+Enter או לחץ מחוץ לתיבה',
  copyPressKeys: 'לא ניתן לכתוב ללוח הגזירים כאן. לחץ במקום זאת על {keys}.',
  removingBackground: 'מסיר רקע…',
  magneticHint: 'לחץ להתחלה, התקדם לאורך הקצה, לחיצה כפולה או Enter לסגירה',
  penHint: 'לחץ להוספת נקודות, גרור לנקודות חלקות; לחץ על הנקודה הראשונה לסגירה',
  warpHint: 'גרור נקודה כדי לכופף את התמונה; Enter מחיל, Esc מבטל',
  sampleAllLayers: 'דגימה מכל השכבות',
  swapSides: 'החלפת רוחב וגובה',
  foregroundToTransparent: 'מקדמה לשקוף',
  batchFailed: 'לא ניתן היה לייצא את התמונות: {error}',
  batchProgress: '{current} מתוך {total}',
} satisfies Record<keyof typeof en, string>
