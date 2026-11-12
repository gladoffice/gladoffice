// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  sections: 'תצוגות גופן',
  info: 'מידע',
  sample: 'דוגמה',
  glyphs: 'גליפים',
  family: 'משפחה',
  style: 'סגנון',
  version: 'גרסה',
  designer: 'מעצב',
  license: 'רישיון',
  glyphCount: 'גליפים',
  unitsPerEm: 'יחידות לכל em',
  scripts: 'כתבים',
  axes: 'צירים משתנים',
  sampleText: 'טקסט לדוגמה',
  sampleDefault: 'דג סקרן שט בים מאוכזב ולפתע מצא חברה',
  noGlyphs: 'הגופן אינו ממפה אף תו.',
  copied: 'הועתק: {char}',
  unknown: 'קובץ זה אינו גופן ש-GladOffice יכול לקרוא.',
  collection: 'אוספי גופנים אינם נתמכים.',
  corrupt: 'הגופן פגום ולא ניתן לקרוא אותו.',
} satisfies Record<keyof typeof en, string>
