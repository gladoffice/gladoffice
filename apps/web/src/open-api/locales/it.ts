// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  openIdle:
    'Questa pagina apre i file che altri siti web inviano a GladOffice. Al momento nessun sito ne sta inviando.',
  openHome: 'Vai a GladOffice',
  openWaiting: 'In attesa del file da {site}…',
  openAsk: '{site} vuole aprire {name} in GladOffice',
  openAskMore:
    'Il file si apre su questo dispositivo. Quando lo salvi in GladOffice, il file modificato torna a {site}.',
  openOpen: 'Apri',
  openCancel: 'Annulla',
  openDone: 'Fatto. Puoi chiudere questa scheda.',
  openKeep: 'Tieni aperta questa scheda mentre modifichi',
  openKeepMore:
    '{name} si è aperto in una nuova scheda. Quando lo salvi lì, torna a {site} tramite questa scheda.',
  openAgain: 'Apri di nuovo',
  openDownloadAsk: 'Scaricare {name} da {site} e aprirlo in GladOffice?',
  openDownloadMore: '{site} vede che scarichi il file. Le tue modifiche non gli vengono rimandate.',
  openDownload: 'Scarica',
  openLoading: 'Download di {name} da {site} in corso…',
  openReady: '{name} è stato scaricato',
  openKeepHere: '{name} si è aperto in una nuova scheda. Puoi chiudere questa.',
  openFailed:
    'Impossibile scaricare {name}. Potrebbe non esserci più, oppure {site} non consente ad altri siti web di leggerlo.',
  openTryAgain: 'Riprova',
  sentGone: 'Il file non c’è più. Aprilo di nuovo dal sito web.',
  sentSavesBack: 'Salvando {name} lo rimandi a {site}.',
  send_closed:
    'La scheda che collega questo file a {site} è chiusa, quindi non è possibile rimandarlo. Le modifiche sono conservate su questo dispositivo.',
  send_refused:
    '{site} non ha accettato il file. Le modifiche sono conservate su questo dispositivo.',
  send_silent:
    '{site} non ha confermato di aver ricevuto il file. Le modifiche sono conservate su questo dispositivo.',
} satisfies Record<keyof typeof en, string>
