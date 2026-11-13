// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: 'מודל תלת-ממדי',
  editIn3d: 'עריכה בעורך 3D',
  resetView: 'איפוס התצוגה',
  wireframe: 'מסגרת תיל',
  grid: 'רשת',
  axes: 'צירים',
  size: 'גודל {x} × {y} × {z}',
  triangles: 'משולשים: {count}',
  vertices: 'קודקודים: {count}',
  missing: 'לא נטען, מחוץ לקובץ זה: {names}',
  errorOutside: 'המודל זקוק לקבצים שאינם כלולים בו: {names}',
  errorDecoder: 'לא ניתן היה לטעון את מפענח {names}.',
  errorUnreadable: 'לא ניתן לקרוא את המודל הזה',
  errorWebgl: 'דפדפן זה אינו יכול להציג מודלים תלת-ממדיים (WebGL אינו זמין)',
  saveFailed: 'לא ניתן היה לשמור את המודל בפורמט זה',
} satisfies Record<keyof typeof en, string>
