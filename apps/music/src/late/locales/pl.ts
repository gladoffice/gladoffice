// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'Dopasuj do szerokości (maks. 100%)',
  regions: 'Przełącz się między górnym paskiem a edytorem',
  statusBar: 'Pasek stanu',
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
  humFileTitle: 'Melodia z pliku audio',
  humFileNote:
    'Najlepiej działa z nagraniem jednego głosu lub instrumentu; pełny miks z akompaniamentem daje słabe wyniki.',
  humFileTooLarge: 'Plik {name} ma więcej niż 16 MiB.',
  humFileTooLong:
    'Nagranie {name} trwa dłużej niż 3 minuty. Wybierz krótsze nagranie jednej linii melodycznej.',
  humFileUndecodable:
    'Ta przeglądarka nie może odczytać pliku {name}. Przekonwertuj go na WAV lub FLAC i spróbuj ponownie.',
  humFileNothing: 'W pliku {name} nie wykryto melodii.',
  humFileFailed: 'Nie udało się zapisać melodii z pliku {name} w postaci nut: {reason}',
  noteValues: 'Wartości rytmiczne',
  noteValuesDouble: 'Podwój',
  noteValuesHalve: 'Podziel na pół',
  noteValuesTooShort:
    'Część nut ma już najkrótszą zapisywalną wartość (1/64), więc nie można skrócić wartości rytmicznych o połowę.',
  noteValuesTuplet:
    'Nieregularna grupa rytmiczna wykraczałaby poza kreskę taktową. Najpierw zmień tę grupę.',
  noteValuesRefused: 'Nie można tu zmienić wartości rytmicznych.',
  refStrip: 'Nagranie odniesienia: {name}',
  refDrag: 'Przeciągnij w bok, aby przesunąć nagranie względem taktów',
  refMissing: 'Na tym urządzeniu nie ma nagrania odniesienia {name}',
  refChoose: 'Wybierz plik…',
  refNotSame: 'To inny plik niż poprzednio. Utwór korzysta teraz z tego pliku.',
  refListen: 'Słuchaj',
  refBoth: 'Oba',
  refScoreOnly: 'Tylko partytura',
  refReferenceOnly: 'Tylko nagranie odniesienia',
  refMute: 'Wycisz nagranie odniesienia',
  refVolume: 'Głośność nagrania odniesienia',
  refBar1: 'Tutaj zaczyna się takt 1',
  refDetectTempo: 'Wykryj tempo nagrania',
  refRemove: 'Usuń',
  refFailed: 'Nie udało się użyć nagrania odniesienia: {reason}',
  stemsTitle: 'Eksportuj stemy',
  stemsFormat: 'Format',
  stemsMuted: 'Uwzględnij wyciszone ścieżki',
  stemsNote:
    'Plik ZIP z jednym plikiem na ścieżkę, wszystkie tej samej długości. Kompresor i limiter na sumie są pominięte, dzięki czemu stemy można zmiksować ponownie.',
  stemsTooBig:
    'stemy zajęłyby około {gb} GB, a ich plik ZIP może pomieścić 2 GB. MP3 jest mniejszy, a wiersz polecenia GladOffice zapisuje każdy stem jako osobny plik',
  stemsLowered:
    'Jedna ze ścieżek była za głośna dla swojego pliku, więc wszystkie stemy zostały ściszone o {db} dB.',
} satisfies Record<keyof typeof en, string>
