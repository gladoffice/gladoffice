// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  signInWith: 'Mit {service} anmelden',
  useToken: 'Stattdessen Zugriffstoken verwenden',
  signedInAs: 'Angemeldet als {name}',
  signedIn: 'Angemeldet',
  signOut: 'Abmelden',
  enterCode: 'Geben Sie diesen Code bei GitHub ein:',
  copy: 'Kopieren',
  copied: 'Kopiert',
  openService: '{service} öffnen',
  waiting: 'Warten auf {service}…',
  cancel: 'Abbrechen',
  goBack: 'Kehren Sie zu GladOffice zurück. Sie können diese Seite schließen.',
  session:
    'Der Schlüsselbund des Systems ist nicht verfügbar: Die Anmeldung bleibt erhalten, bis Sie GladOffice schließen.',
  failedDenied: 'Die Anmeldung wurde abgelehnt.',
  failedExpired: 'Die Zeit für die Anmeldung ist abgelaufen. Versuchen Sie es erneut.',
  failedPort:
    'Ein anderes Programm auf diesem Computer blockiert die Anmeldung. Schließen Sie es oder verwenden Sie ein Zugriffstoken.',
  failedOffline: '{service} ist nicht erreichbar. Prüfen Sie Ihre Verbindung.',
  failedBusy: '{service} ist ausgelastet. Versuchen Sie es später erneut.',
  failed: 'Die Anmeldung ist fehlgeschlagen: {error}',
  signedOut: 'Ihre Anmeldung ist abgelaufen. Melden Sie sich erneut an.',
  repository: 'Repository',
  chooseRepository: 'Repository auswählen',
  loading: 'Wird geladen…',
  createRepository: 'Repository erstellen',
  allowRepository: 'GladOffice ein Repository nutzen lassen',
  noRepository:
    'GladOffice darf noch kein Repository nutzen. Wählen Sie eines bei GitHub aus oder erstellen Sie zuerst eines.',
  repositoryRefused:
    'GladOffice darf nicht in dieses Repository schreiben. Wählen Sie es über „GladOffice ein Repository nutzen lassen“ aus.',
  account: 'Konto',
  chooseAccount: 'Konto auswählen',
  accountRefused:
    'Cloudflare hat dies nicht erlaubt. Melden Sie sich ab und dann mit dem richtigen Konto an.',
  tokenPage: 'Token-Seite bei GitHub öffnen',
  tokenRepository: 'Wählen Sie dort das Repository aus und erstellen Sie das Token.',
  tokenPaste: 'Fügen Sie das Token hier ein.',
  importSteps: 'Wählen Sie dort GitHub und {repository} aus und klicken Sie auf Save and Deploy.',
} satisfies Record<keyof typeof en, string>
