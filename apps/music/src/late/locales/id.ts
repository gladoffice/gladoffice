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
  humFileTitle: 'Melody from audio file',
  humFileNote:
    'Works best for a single voice or instrument; a full mix with accompaniment gives poor results.',
  humFileTooLarge: '{name} is larger than 16 MiB.',
  humFileTooLong: '{name} is longer than 3 minutes. Choose a shorter recording of one melody line.',
  humFileUndecodable: 'This browser cannot read {name}. Convert it to WAV or FLAC and try again.',
  humFileNothing: 'No melody was heard in {name}.',
  humFileFailed: '{name} could not be transcribed: {reason}',
  noteValues: 'Nilai not',
  noteValuesDouble: 'Gandakan',
  noteValuesHalve: 'Bagi dua',
  noteValuesTooShort:
    'Sebagian not sudah bernilai paling pendek yang dapat ditulis (not 1/64), jadi nilai not tidak dapat dibagi dua.',
  noteValuesTuplet: 'Tuplet akan melintasi garis birama. Ubah tuplet terlebih dahulu.',
  noteValuesRefused: 'Nilai not tidak dapat diubah di sini.',
} satisfies Record<keyof typeof en, string>
