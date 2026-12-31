// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  openIdle:
    'Ta strona otwiera pliki, które inne witryny wysyłają do GladOffice. Teraz żadna witryna niczego nie wysyła.',
  openHome: 'Przejdź do GladOffice',
  openWaiting: 'Oczekiwanie na plik z witryny {site}…',
  openAsk: 'Witryna {site} chce otworzyć plik {name} w GladOffice',
  openAskMore:
    'Plik otworzy się na tym urządzeniu. Gdy zapiszesz go w GladOffice, edytowany plik wróci do witryny {site}.',
  openOpen: 'Otwórz',
  openCancel: 'Anuluj',
  openDone: 'Gotowe. Możesz zamknąć tę kartę.',
  openKeep: 'Nie zamykaj tej karty podczas edycji',
  openKeepMore:
    'Plik {name} otwarto w nowej karcie. Gdy go tam zapiszesz, wróci przez tę kartę do witryny {site}.',
  openAgain: 'Otwórz ponownie',
  openDownloadAsk: 'Pobrać plik {name} z witryny {site} i otworzyć go w GladOffice?',
  openDownloadMore: 'Witryna {site} widzi, że pobierasz plik. Twoje zmiany do niej nie wrócą.',
  openDownload: 'Pobierz',
  openLoading: 'Pobieranie pliku {name} z witryny {site}…',
  openReady: 'Plik {name} został pobrany',
  openKeepHere: 'Plik {name} otwarto w nowej karcie. Tę możesz zamknąć.',
  openFailed:
    'Nie udało się pobrać pliku {name}. Być może już go nie ma albo witryna {site} nie pozwala innym witrynom go odczytać.',
  openTryAgain: 'Spróbuj ponownie',
  sentGone: 'Tego pliku już tam nie ma. Otwórz go ponownie z witryny.',
  sentSavesBack: 'Zapisanie pliku {name} odeśle go do witryny {site}.',
  send_closed:
    'Karta łącząca ten plik z witryną {site} jest zamknięta, więc nie można go odesłać. Twoje zmiany są zachowane na tym urządzeniu.',
  send_refused: 'Witryna {site} nie przyjęła pliku. Twoje zmiany są zachowane na tym urządzeniu.',
  send_silent:
    'Witryna {site} nie potwierdziła otrzymania pliku. Twoje zmiany są zachowane na tym urządzeniu.',
} satisfies Record<keyof typeof en, string>
