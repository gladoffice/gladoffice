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
  damaged: 'This file looks damaged or is not a video',
  noPicture: "This browser cannot show this video's picture; the sound still plays",
  noPictureSilent: "This browser cannot show this video's picture",
  saveFailed: 'تعذّر حفظ هذا الفيديو بهذه الصيغة',
  noSound: 'لا يستطيع هذا المتصفح ترميز الصوت لتنسيق {format}: الفيديو المحفوظ بلا صوت',
  scaledDown:
    'لا يستطيع هذا المتصفح ترميز {format} بحجم الفيديو هذا: تم الحفظ بحجم {width} × {height}',
} satisfies Record<keyof typeof en, string>
