// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'Laraskan mengikut lebar (hingga 100%)',
  regions: 'Beralih antara bar atas dengan editor',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'Rakam melodi',
  humCountIn: 'Mula menyanyi selepas kiraan awal: {beats}',
  humRecording: 'Sedang merakam. Nyanyikan atau senandungkan satu baris melodi.',
  humLevel: 'Aras input',
  humStop: 'Henti',
  humAnalysing: 'Sedang mendengar melodi…',
  humSummary: '{notes} not dalam {bars} bar, dinyanyikan dalam nada {key}',
  humPreview: 'Not yang didengar, bar demi bar',
  humGrid: 'Grid',
  humEighths: 'Kuaver',
  humSixteenths: 'Semikuaver',
  humOctave: 'Oktaf',
  humOctaveDown: 'Turun satu oktaf',
  humOctaveUp: 'Naik satu oktaf',
  humAsSung: 'Seperti dinyanyikan',
  humAsSungTooltip: 'Tulis not seperti yang dinyanyikan tanpa melaraskannya mengikut skala nada',
  humToKey: 'Transposisikan ke nada dasar skor ({key})',
  humInsert: 'Sisipkan',
  humAgain: 'Rakam semula',
  humDenied:
    'Akses mikrofon ditolak. Benarkan penggunaan mikrofon untuk laman ini dalam tetapan laman pelayar, kemudian cuba lagi.',
  humNoMicrophone: 'Mikrofon tidak ditemui. Sambungkan mikrofon dan cuba lagi.',
  humUnsupported: 'Pelayar ini tidak dapat merakam daripada mikrofon.',
  humNothing:
    'Tiada melodi kedengaran. Nyanyikan atau senandungkan melodi sedikit lebih kuat, satu not pada satu masa.',
  humFailed: 'Melodi tidak dapat dirakam: {reason}',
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
  noteValuesHalve: 'Kurangkan separuh',
  noteValuesTooShort:
    'Sesetengah not sudah mempunyai nilai terpendek yang dapat ditulis (not 1/64), jadi nilai not tidak boleh dikurangkan separuh.',
  noteValuesTuplet: 'Tuplet akan merentasi garis bar. Ubah tuplet itu dahulu.',
  noteValuesRefused: 'Nilai not tidak boleh diubah di sini.',
} satisfies Record<keyof typeof en, string>
