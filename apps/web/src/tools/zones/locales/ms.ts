// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  date: 'Tarikh',
  chooseDate: 'Pilih tarikh',
  previousMonth: 'Bulan sebelumnya',
  nextMonth: 'Bulan seterusnya',
  time: 'Waktu di {city}',
  now: 'Sekarang',
  copy: 'Salin waktu pilihan di semua bandar',
  add: 'Tambah bandar, negara atau rantau',
  nothingFound:
    'Tiada bandar ditemui. Cuba bandar lebih besar yang berdekatan, atau cari negara atau rantau berkenaan.',
  yourTime: 'Waktu anda',
  remove: 'Buang {city}',
  workingHours: 'Waktu kerja, {from} hingga {to}',
  everyone: 'Waktu kerja yang bertindih',
  nobody: 'Waktu kerja semua bandar tidak bertindih.',
  forward: 'Pada {date}, jam diawalkan sebanyak {time}',
  back: 'Pada {date}, jam dilewatkan sebanyak {time}',
} satisfies Record<keyof typeof en, string>
