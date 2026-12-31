// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  cloudGoOnAsk: 'Google Drive wird in einem eigenen Fenster geöffnet.',
  cloudGoOn: 'Weiter',
  cloudWaiting:
    'Fahren Sie im Google-Fenster fort. Wenn Sie fertig sind, schließt es sich automatisch.',
  cloudWaitingBrowser: 'Go on in your browser. When you are done there, come back here.',
  cloudOpenAgain: 'Fenster erneut öffnen',
  cloudWindowDone: 'Fertig. Sie können dieses Fenster schließen.',
  cloudSaveWhere: 'Wo soll die Datei in Google Drive gespeichert werden?',
  cloudMyDrive: 'Meine Ablage',
  cloudChooseFolder: 'Ordner auswählen…',
  cloudChanged:
    '„{name}“ wurde in Google Drive geändert, seit die Datei hier geöffnet wurde. Möchten Sie die Datei durch Ihre Version ersetzen oder Ihre Version als Kopie speichern?',
  cloudSaveCopy: 'Als Kopie speichern',
  cloudKept: 'Ihre Änderungen bleiben auf diesem Gerät erhalten.',
  cloudError_offline: 'Google Drive ist nicht erreichbar. Prüfen Sie die Verbindung.',
  'cloudError_signed-out': 'Google Drive hat die Anmeldung abgelehnt.',
  cloudError_gone:
    'Die Datei ist nicht mehr in Google Drive oder lässt sich mit diesem Google-Konto nicht öffnen.',
  cloudError_denied: 'Google Drive lässt diese Aktion für die Datei oder den Ordner nicht zu.',
  cloudError_busy:
    'Google Drive ist gerade ausgelastet. Versuchen Sie es in ein paar Minuten erneut.',
  cloudError_full: 'Der Speicherplatz in Google Drive ist aufgebraucht.',
  'cloudError_google-format':
    'Dies ist ein Google-Dokument. Laden Sie es in Google Drive als Office-Datei herunter und öffnen Sie die heruntergeladene Datei.',
  'cloudError_too-large':
    'Dateien über 5 MB lassen sich in diesem Browser nicht in Google Drive speichern.',
  cloudError_unconfirmed: 'Google Drive hat den vollständigen Empfang der Datei nicht bestätigt.',
  cloudError_failed: 'Google Drive hat einen Fehler gemeldet.',
} satisfies Record<keyof typeof en, string>
