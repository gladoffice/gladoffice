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
  noteValues: 'Note values',
  noteValuesDouble: 'Double',
  noteValuesHalve: 'Halve',
  noteValuesTooShort:
    'Some notes are already as short as they can be written (64ths), so the note values cannot be halved.',
  noteValuesTuplet: 'A tuplet would cross a bar line. Change the tuplet first.',
  noteValuesRefused: 'The note values cannot be changed here.',
} satisfies Record<keyof typeof en, string>
