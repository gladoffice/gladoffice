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
  damaged: 'يبدو أن هذا الملف تالف أو أنه ليس ملف فيديو',
  noPicture: 'يتعذر على هذا المتصفح عرض صورة الفيديو، لكن الصوت يستمر في التشغيل',
  noPictureSilent: 'يتعذر على هذا المتصفح عرض صورة الفيديو',
  saveFailed: 'تعذّر حفظ هذا الفيديو بهذه الصيغة',
  noSound: 'لا يستطيع هذا المتصفح ترميز الصوت لتنسيق {format}: الفيديو المحفوظ بلا صوت',
  scaledDown:
    'لا يستطيع هذا المتصفح ترميز {format} بحجم الفيديو هذا: تم الحفظ بحجم {width} × {height}',
  // English until translated
  opusSound:
    'الصوت بترميز Opus لأن هذا المتصفح لا يستطيع ترميز AAC. قد يتعذّر تشغيله في بعض المشغّلات والتطبيقات',
  installAdvice: 'لإضافة دعم MP4 (H.264 وAAC)، نفّذ {command} في الطرفية ثم أعد تشغيل GladOffice.',
  installAdviceGeneric:
    'لإضافة دعم MP4 (H.264 وAAC)، ثبّت إضافات GStreamer من مجموعة «Bad» الخاصة بتوزيعتك، ثم أعد تشغيل GladOffice.',
} satisfies Record<keyof typeof en, string>
