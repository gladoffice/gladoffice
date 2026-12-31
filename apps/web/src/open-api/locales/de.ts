// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  openIdle:
    'Diese Seite öffnet Dateien, die andere Websites an GladOffice senden. Zurzeit sendet keine Website eine Datei.',
  openHome: 'Zu GladOffice',
  openWaiting: 'Warten auf die Datei von {site}…',
  openAsk: '{site} möchte {name} in GladOffice öffnen',
  openAskMore:
    'Die Datei wird auf diesem Gerät geöffnet. Wenn Sie sie in GladOffice speichern, geht die bearbeitete Datei zurück an {site}.',
  openOpen: 'Öffnen',
  openCancel: 'Abbrechen',
  openDone: 'Fertig. Sie können diesen Tab schließen.',
  openKeep: 'Lassen Sie diesen Tab während der Bearbeitung geöffnet',
  openKeepMore:
    '{name} wurde in einem neuen Tab geöffnet. Wenn Sie die Datei dort speichern, geht sie über diesen Tab zurück an {site}.',
  openAgain: 'Erneut öffnen',
  openDownloadAsk: '{name} von {site} herunterladen und in GladOffice öffnen?',
  openDownloadMore:
    '{site} sieht, dass Sie die Datei herunterladen. Ihre Änderungen werden nicht dorthin zurückgesendet.',
  openDownload: 'Herunterladen',
  openLoading: '{name} wird von {site} heruntergeladen…',
  openReady: '{name} wurde heruntergeladen',
  openKeepHere: '{name} wurde in einem neuen Tab geöffnet. Diesen Tab können Sie schließen.',
  openFailed:
    '{name} konnte nicht heruntergeladen werden. Vielleicht gibt es die Datei nicht mehr, oder {site} erlaubt anderen Websites nicht, sie zu lesen.',
  openTryAgain: 'Erneut versuchen',
  sentGone: 'Die Datei ist nicht mehr vorhanden. Öffnen Sie sie erneut von der Website aus.',
  sentSavesBack: 'Beim Speichern wird {name} an {site} zurückgesendet.',
  send_closed:
    'Der Tab, der diese Datei mit {site} verbindet, ist geschlossen; sie kann daher nicht zurückgesendet werden. Ihre Änderungen bleiben auf diesem Gerät erhalten.',
  send_refused:
    '{site} hat die Datei nicht angenommen. Ihre Änderungen bleiben auf diesem Gerät erhalten.',
  send_silent:
    '{site} hat den Erhalt der Datei nicht bestätigt. Ihre Änderungen bleiben auf diesem Gerät erhalten.',
} satisfies Record<keyof typeof en, string>
