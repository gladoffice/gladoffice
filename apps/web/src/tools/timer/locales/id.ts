// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  countdown: 'Hitung mundur',
  stopwatch: 'Stopwatch',
  timer: 'Pewaktu',
  hours: 'Jam',
  minutes: 'Menit',
  seconds: 'Detik',
  start: 'Mulai',
  pause: 'Jeda',
  goOn: 'Lanjutkan',
  startOver: 'Mulai ulang',
  moreTime: 'Tambah {time}',
  stopSound: 'Matikan bunyi',
  remove: 'Hapus pewaktu ini',
  endsAt: 'Selesai pukul {time}',
  paused: 'Dijeda',
  over: 'Waktu habis',
  sound: 'Bunyi saat waktu habis',
  notification: 'Notifikasi saat waktu habis',
  notificationBlocked:
    'Notifikasi GladOffice dinonaktifkan. Anda dapat mengizinkannya di pengaturan browser atau komputer.',
  fullScreen: 'Layar penuh',
  leaveFullScreen: 'Keluar dari layar penuh',
  stop: 'Hentikan',
  lap: 'Putaran',
  laps: 'Daftar putaran',
  lapTime: 'Waktu',
  total: 'Total waktu',
  reset: 'Atur ulang',
} satisfies Record<keyof typeof en, string>
