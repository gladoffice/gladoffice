// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  date: 'Tanggal',
  chooseDate: 'Pilih tanggal',
  previousMonth: 'Bulan sebelumnya',
  nextMonth: 'Bulan berikutnya',
  time: 'Waktu di {city}',
  now: 'Sekarang',
  copy: 'Salin waktu ini untuk semua kota',
  add: 'Tambahkan kota, negara, atau wilayah',
  nothingFound:
    'Kota tidak ditemukan. Coba cari kota yang lebih besar di sekitarnya, atau cari negara atau wilayahnya.',
  yourTime: 'Waktu Anda',
  remove: 'Hapus {city}',
  workingHours: 'Jam kerja, dari {from} hingga {to}',
  everyone: 'Jam kerja di semua kota',
  nobody: 'Tidak ada jam kerja yang bertepatan di semua kota.',
  forward: 'Jam dimajukan {time} pada {date}',
  back: 'Jam dimundurkan {time} pada {date}',
} satisfies Record<keyof typeof en, string>
