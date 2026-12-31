// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  cloudGoOnAsk: 'Google Drive si apre in una finestra separata.',
  cloudGoOn: 'Continua',
  cloudWaiting: 'Continua nella finestra di Google. Quando hai finito, si chiude da sola.',
  cloudWaitingBrowser: 'Go on in your browser. When you are done there, come back here.',
  cloudOpenAgain: 'Riapri la finestra',
  cloudWindowDone: 'Operazione completata. Puoi chiudere questa finestra.',
  cloudSaveWhere: 'Dove vuoi salvarlo in Google Drive?',
  cloudMyDrive: 'Il mio Drive',
  cloudChooseFolder: 'Scegli una cartella…',
  cloudChanged:
    '{name} è stato modificato in Google Drive dopo l’apertura qui. Vuoi sostituirlo con la tua versione o salvare la tua versione come copia?',
  cloudSaveCopy: 'Salva come copia',
  cloudKept: 'Le tue modifiche restano su questo dispositivo.',
  cloudError_offline: 'Impossibile raggiungere Google Drive. Controlla la connessione.',
  'cloudError_signed-out': 'Google Drive ha rifiutato l’accesso.',
  cloudError_gone:
    'Il file non è più in Google Drive oppure questo Account Google non può aprirlo.',
  cloudError_denied: 'Google Drive non consente questa operazione sul file o sulla cartella.',
  cloudError_busy: 'Google Drive è occupato. Riprova tra qualche minuto.',
  cloudError_full: 'Lo spazio su Google Drive è esaurito.',
  'cloudError_google-format':
    'Questo è un documento Google. Scaricalo da Google Drive in formato Office, poi apri il file scaricato.',
  'cloudError_too-large': 'In questo browser non puoi salvare su Google Drive file di oltre 5 MB.',
  cloudError_unconfirmed: 'Google Drive non ha confermato la ricezione del file completo.',
  cloudError_failed: 'Google Drive ha restituito un errore.',
} satisfies Record<keyof typeof en, string>
