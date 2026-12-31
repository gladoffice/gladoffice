// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  signInWith: 'Aanmelden met {service}',
  useToken: 'In plaats daarvan een toegangstoken gebruiken',
  signedInAs: 'Aangemeld als {name}',
  signedIn: 'Aangemeld',
  signOut: 'Afmelden',
  enterCode: 'Voer deze code in op GitHub:',
  copy: 'Kopiëren',
  copied: 'Gekopieerd',
  openService: '{service} openen',
  waiting: 'Wachten op {service}…',
  cancel: 'Annuleren',
  goBack: 'Ga terug naar GladOffice. Je kunt deze pagina sluiten.',
  session:
    'De sleutelhanger van het systeem is niet beschikbaar: de aanmelding blijft bewaard tot je GladOffice sluit.',
  failedDenied: 'De aanmelding is geweigerd.',
  failedExpired: 'De tijd voor het aanmelden is verstreken. Probeer het opnieuw.',
  failedPort:
    'Een ander programma op deze computer blokkeert de aanmelding. Sluit het of gebruik een toegangstoken.',
  failedOffline: '{service} is niet bereikbaar. Controleer je verbinding.',
  failedBusy: '{service} is druk. Probeer het later opnieuw.',
  failed: 'Aanmelden is mislukt: {error}',
  signedOut: 'Je aanmelding is verlopen. Meld je opnieuw aan.',
  repository: 'Repository',
  chooseRepository: 'Kies een repository',
  loading: 'Laden…',
  createRepository: 'Een repository maken',
  allowRepository: 'GladOffice een repository laten gebruiken',
  noRepository:
    'GladOffice mag nog geen repository gebruiken. Kies er een op GitHub of maak er eerst een.',
  repositoryRefused:
    'GladOffice mag niet in deze repository schrijven. Kies hem met ‘GladOffice een repository laten gebruiken’.',
  account: 'Account',
  chooseAccount: 'Kies een account',
  accountRefused:
    'Cloudflare heeft dit niet toegestaan. Meld je af en meld je daarna aan met het juiste account.',
  tokenPage: 'De tokenpagina op GitHub openen',
  tokenRepository: 'Kies daar de repository en maak het token.',
  tokenPaste: 'Plak het token hier.',
  importSteps: 'Kies daar GitHub en {repository} en klik op Save and Deploy.',
} satisfies Record<keyof typeof en, string>
