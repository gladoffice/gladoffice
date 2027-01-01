// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  countdown: 'उलटी गिनती',
  stopwatch: 'स्टॉपवॉच',
  timer: 'टाइमर',
  hours: 'घंटे',
  minutes: 'मिनट',
  seconds: 'सेकंड',
  start: 'शुरू करें',
  pause: 'ठहराएँ',
  goOn: 'जारी रखें',
  startOver: 'फिर से शुरू करें',
  moreTime: '{time} जोड़ें',
  stopSound: 'आवाज़ बंद करें',
  remove: 'यह टाइमर हटाएँ',
  endsAt: '{time} पर पूरा होगा',
  paused: 'रुका हुआ है',
  over: 'समय पूरा हुआ',
  sound: 'समय पूरा होने पर आवाज़',
  notification: 'समय पूरा होने पर सूचना',
  notificationBlocked:
    'GladOffice के लिए सूचनाएँ बंद हैं। आप ब्राउज़र या कंप्यूटर की सेटिंग में उनकी अनुमति दे सकते हैं।',
  fullScreen: 'पूर्ण स्क्रीन',
  leaveFullScreen: 'पूर्ण स्क्रीन से बाहर निकलें',
  stop: 'रोकें',
  lap: 'लैप',
  laps: 'लैप',
  lapTime: 'समय',
  total: 'कुल',
  reset: 'रीसेट करें',
} satisfies Record<keyof typeof en, string>
