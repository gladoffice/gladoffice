// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'Dopasuj do szerokości (maks. 100%)',
  regions: 'Przełącz się między górnym paskiem a edytorem',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'Nagraj melodię',
  humCountIn: 'Zacznij śpiewać po odliczeniu: {beats}',
  humRecording: 'Trwa nagrywanie. Zaśpiewaj lub zanuć jedną linię melodyczną.',
  humLevel: 'Poziom sygnału wejściowego',
  humStop: 'Zatrzymaj',
  humAnalysing: 'Rozpoznawanie melodii…',
  humSummary: 'Liczba nut: {notes}, liczba taktów: {bars}, tonacja śpiewu: {key}',
  humPreview: 'Rozpoznane nuty, takt po takcie',
  humGrid: 'Siatka',
  humEighths: 'Ósemki',
  humSixteenths: 'Szesnastki',
  humOctave: 'Oktawa',
  humOctaveDown: 'O oktawę w dół',
  humOctaveUp: 'O oktawę w górę',
  humAsSung: 'Jak zaśpiewano',
  humAsSungTooltip: 'Zapisz zaśpiewane dźwięki bez dopasowywania ich do skali danej tonacji',
  humToKey: 'Transponuj do tonacji partytury ({key})',
  humInsert: 'Wstaw',
  humAgain: 'Nagraj ponownie',
  humDenied:
    'Odmówiono dostępu do mikrofonu. Zezwól tej witrynie na korzystanie z niego w ustawieniach przeglądarki i spróbuj ponownie.',
  humNoMicrophone: 'Nie znaleziono mikrofonu. Podłącz go i spróbuj ponownie.',
  humUnsupported: 'Ta przeglądarka nie obsługuje nagrywania z mikrofonu.',
  humNothing: 'Nie wykryto melodii. Zaśpiewaj lub zanuć nieco głośniej, po jednym dźwięku.',
  humFailed: 'Nie udało się nagrać melodii: {reason}',
  noteValues: 'Note values',
  noteValuesDouble: 'Double',
  noteValuesHalve: 'Halve',
  noteValuesTooShort:
    'Some notes are already as short as they can be written (64ths), so the note values cannot be halved.',
  noteValuesTuplet: 'A tuplet would cross a bar line. Change the tuplet first.',
  noteValuesRefused: 'The note values cannot be changed here.',
} satisfies Record<keyof typeof en, string>
