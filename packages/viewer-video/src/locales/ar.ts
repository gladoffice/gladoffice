// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  video: 'فيديو',
  play: 'تشغيل',
  pause: 'إيقاف مؤقت',
  frameBack: 'الإطار السابق',
  frameForward: 'الإطار التالي',
  position: 'الموضع',
  speed: 'السرعة',
  volume: 'مستوى الصوت',
  mute: 'كتم الصوت',
  unmute: 'إلغاء كتم الصوت',
  fullScreen: 'ملء الشاشة',
  exitFullScreen: 'الخروج من ملء الشاشة',
  markStart: 'تحديد البداية',
  markEnd: 'تحديد النهاية',
  clearPart: 'مسح المقطع',
  part: 'المقطع {start} – {end}',
  saveFrame: 'حفظ الإطار بصيغة PNG',
  editFrame: 'تحرير الإطار في محرر الصور',
  cannotPlay: 'لا يمكن تشغيل هذا الفيديو في هذا المتصفح',
  saveFailed: 'تعذّر حفظ هذا الفيديو بهذه الصيغة',
  noSound: 'This browser cannot encode the sound for {format}: the saved video has no sound',
  scaledDown:
    'This browser cannot encode {format} at this video size: it was saved at {width} × {height}',
} satisfies Record<keyof typeof en, string>
