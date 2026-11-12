// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: 'מודל תלת-ממדי',
  editIn3d: 'Edit in 3D editor',
  resetView: 'איפוס התצוגה',
  wireframe: 'מסגרת תיל',
  grid: 'רשת',
  axes: 'צירים',
  size: 'גודל {x} × {y} × {z}',
  triangles: 'משולשים: {count}',
  vertices: 'קודקודים: {count}',
  missing: 'לא נטען, מחוץ לקובץ זה: {names}',
  errorOutside: 'המודל זקוק לקבצים שאינם כלולים בו: {names}',
  errorDecoder: 'המודל זקוק למפענח שאינו כלול: {names}',
  errorUnreadable: 'לא ניתן לקרוא את המודל הזה',
  errorWebgl: 'דפדפן זה אינו יכול להציג מודלים תלת-ממדיים (WebGL אינו זמין)',
  saveFailed: 'לא ניתן היה לשמור את המודל בפורמט זה',
} satisfies Record<keyof typeof en, string>
