// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  signInWith: 'Zaloguj się przez {service}',
  useToken: 'Użyj zamiast tego tokenu dostępu',
  signedInAs: 'Zalogowano jako {name}',
  signedIn: 'Zalogowano',
  signOut: 'Wyloguj się',
  enterCode: 'Wpisz ten kod w serwisie GitHub:',
  copy: 'Kopiuj',
  copied: 'Skopiowano',
  openService: 'Otwórz {service}',
  waiting: 'Oczekiwanie na {service}…',
  cancel: 'Anuluj',
  goBack: 'Wróć do GladOffice. Możesz zamknąć tę stronę.',
  session:
    'Pęk kluczy systemu jest niedostępny: logowanie zostanie zachowane do zamknięcia GladOffice.',
  failedDenied: 'Logowanie zostało odrzucone.',
  failedExpired: 'Upłynął czas na zalogowanie. Spróbuj ponownie.',
  failedPort:
    'Inny program na tym komputerze blokuje logowanie. Zamknij go lub użyj tokenu dostępu.',
  failedOffline: 'Nie można połączyć się z {service}. Sprawdź połączenie.',
  failedBusy: 'Serwis {service} jest przeciążony. Spróbuj ponownie później.',
  failed: 'Logowanie nie powiodło się: {error}',
  signedOut: 'Twoja sesja wygasła. Zaloguj się ponownie.',
  repository: 'Repozytorium',
  chooseRepository: 'Wybierz repozytorium',
  loading: 'Wczytywanie…',
  createRepository: 'Utwórz repozytorium',
  allowRepository: 'Pozwól GladOffice używać repozytorium',
  noRepository:
    'GladOffice nie może jeszcze używać żadnego repozytorium. Wybierz je w serwisie GitHub lub najpierw utwórz.',
  repositoryRefused:
    'GladOffice nie może zapisywać w tym repozytorium. Wybierz je za pomocą „Pozwól GladOffice używać repozytorium”.',
  account: 'Konto',
  chooseAccount: 'Wybierz konto',
  accountRefused: 'Cloudflare na to nie pozwolił. Wyloguj się, a potem zaloguj na właściwe konto.',
  tokenPage: 'Otwórz stronę tokenów w serwisie GitHub',
  tokenRepository: 'Wybierz tam repozytorium i utwórz token.',
  tokenPaste: 'Wklej token tutaj.',
  importSteps: 'Wybierz tam GitHub i {repository}, a następnie naciśnij Save and Deploy.',
} satisfies Record<keyof typeof en, string>
