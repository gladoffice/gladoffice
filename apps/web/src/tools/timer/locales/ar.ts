// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  countdown: 'عدّ تنازلي',
  stopwatch: 'ساعة إيقاف',
  timer: 'المؤقت',
  hours: 'ساعات',
  minutes: 'دقائق',
  seconds: 'ثوانٍ',
  start: 'بدء',
  pause: 'إيقاف مؤقت',
  goOn: 'متابعة',
  startOver: 'بدء من جديد',
  moreTime: 'إضافة {time}',
  stopSound: 'إيقاف الصوت',
  remove: 'إزالة هذا المؤقت',
  endsAt: 'ينتهي عند {time}',
  paused: 'متوقف مؤقتًا',
  over: 'انتهى الوقت',
  sound: 'صوت عند الانتهاء',
  notification: 'إشعار عند الانتهاء',
  notificationBlocked:
    'إشعارات GladOffice متوقفة. يمكنك السماح بها في إعدادات المتصفح أو الكمبيوتر.',
  fullScreen: 'ملء الشاشة',
  leaveFullScreen: 'الخروج من ملء الشاشة',
  stop: 'إيقاف',
  lap: 'دورة',
  laps: 'الدورات',
  lapTime: 'الوقت',
  total: 'الإجمالي',
  reset: 'إعادة ضبط',
} satisfies Record<keyof typeof en, string>
