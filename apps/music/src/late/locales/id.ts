// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'Sesuaikan dengan lebar (maks. 100%)',
  regions: 'Beralih antara bilah atas dan editor',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'Rekam melodi',
  humCountIn: 'Mulai bernyanyi setelah hitungan awal: {beats}',
  humRecording: 'Sedang merekam. Nyanyikan atau senandungkan satu alur melodi.',
  humLevel: 'Level masukan',
  humStop: 'Berhenti',
  humAnalysing: 'Sedang mendengarkan melodi…',
  humSummary: '{notes} not dalam {bars} birama, dinyanyikan dalam nada dasar {key}',
  humPreview: 'Not yang terdengar, birama demi birama',
  humGrid: 'Kisi',
  humEighths: 'Not seperdelapan',
  humSixteenths: 'Not seperenam belas',
  humOctave: 'Oktaf',
  humOctaveDown: 'Turun satu oktaf',
  humOctaveUp: 'Naik satu oktaf',
  humAsSung: 'Sesuai nyanyian',
  humAsSungTooltip: 'Tulis not sesuai nyanyian tanpa menyesuaikannya ke tangga nada yang digunakan',
  humToKey: 'Transposisikan ke nada dasar partitur ({key})',
  humInsert: 'Sisipkan',
  humAgain: 'Rekam lagi',
  humDenied:
    'Akses mikrofon ditolak. Izinkan penggunaan mikrofon untuk situs ini di setelan situs pada peramban, lalu coba lagi.',
  humNoMicrophone: 'Mikrofon tidak ditemukan. Sambungkan mikrofon, lalu coba lagi.',
  humUnsupported: 'Peramban ini tidak dapat merekam dari mikrofon.',
  humNothing:
    'Tidak terdengar melodi. Nyanyikan atau senandungkan sedikit lebih keras, satu nada setiap kali.',
  humFailed: 'Melodi tidak dapat direkam: {reason}',
  noteValues: 'Note values',
  noteValuesDouble: 'Double',
  noteValuesHalve: 'Halve',
  noteValuesTooShort:
    'Some notes are already as short as they can be written (64ths), so the note values cannot be halved.',
  noteValuesTuplet: 'A tuplet would cross a bar line. Change the tuplet first.',
  noteValuesRefused: 'The note values cannot be changed here.',
} satisfies Record<keyof typeof en, string>
