// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  cloudGoOnAsk: 'Google Drive otworzy się w osobnym oknie.',
  cloudGoOn: 'Dalej',
  cloudWaiting: 'Kontynuuj w oknie Google. Po zakończeniu okno zamknie się samo.',
  cloudWaitingBrowser: 'Go on in your browser. When you are done there, come back here.',
  cloudOpenAgain: 'Otwórz okno ponownie',
  cloudWindowDone: 'Gotowe. Możesz zamknąć to okno.',
  cloudSaveWhere: 'Gdzie zapisać plik w Google Drive?',
  cloudMyDrive: 'Mój dysk',
  cloudChooseFolder: 'Wybierz folder…',
  cloudChanged:
    'Od czasu otwarcia tutaj plik „{name}” został zmieniony w Google Drive. Zastąpić go Twoją wersją czy zapisać ją jako kopię?',
  cloudSaveCopy: 'Zapisz jako kopię',
  cloudKept: 'Twoje zmiany są zachowane na tym urządzeniu.',
  cloudError_offline: 'Nie można połączyć się z Google Drive. Sprawdź połączenie.',
  'cloudError_signed-out': 'Google Drive odrzucił próbę logowania.',
  cloudError_gone: 'Pliku nie ma już w Google Drive lub to konto Google nie ma do niego dostępu.',
  cloudError_denied: 'Google Drive nie zezwala na tę operację dla tego pliku lub folderu.',
  cloudError_busy: 'Google Drive jest zajęty. Spróbuj ponownie za kilka minut.',
  cloudError_full: 'Na tym dysku Google Drive brakuje miejsca.',
  'cloudError_google-format':
    'To dokument Google. Pobierz go z Google Drive w formacie Office, a następnie otwórz pobrany plik.',
  'cloudError_too-large':
    'W tej przeglądarce nie można zapisywać w Google Drive plików większych niż 5 MB.',
  cloudError_unconfirmed: 'Google Drive nie potwierdził odebrania całego pliku.',
  cloudError_failed: 'Google Drive zwrócił błąd.',
} satisfies Record<keyof typeof en, string>
