// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  openIdle:
    'Deze pagina opent bestanden die andere websites naar GladOffice sturen. Op dit moment stuurt geen website iets.',
  openHome: 'Naar GladOffice',
  openWaiting: 'Wachten op het bestand van {site}…',
  openAsk: '{site} wil {name} openen in GladOffice',
  openAskMore:
    'Het bestand wordt op dit apparaat geopend. Als je het in GladOffice opslaat, gaat het bewerkte bestand terug naar {site}.',
  openOpen: 'Openen',
  openCancel: 'Annuleren',
  openDone: 'Klaar. Je kunt dit tabblad sluiten.',
  openKeep: 'Houd dit tabblad open terwijl je bewerkt',
  openKeepMore:
    '{name} is in een nieuw tabblad geopend. Als je het daar opslaat, gaat het via dit tabblad terug naar {site}.',
  openAgain: 'Opnieuw openen',
  openDownloadAsk: '{name} downloaden van {site} en openen in GladOffice?',
  openDownloadMore:
    '{site} ziet dat je het bestand downloadt. Je wijzigingen gaan niet terug naar de site.',
  openDownload: 'Downloaden',
  openLoading: '{name} downloaden van {site}…',
  openReady: '{name} is gedownload',
  openKeepHere: '{name} is in een nieuw tabblad geopend. Je kunt dit tabblad sluiten.',
  openFailed:
    '{name} kan niet worden gedownload. Misschien bestaat het niet meer, of laat {site} andere websites het niet lezen.',
  openTryAgain: 'Opnieuw proberen',
  sentGone: 'Het bestand is er niet meer. Open het opnieuw vanaf de website.',
  sentSavesBack: 'Bij het opslaan wordt {name} teruggestuurd naar {site}.',
  send_closed:
    'Het tabblad dat dit bestand aan {site} koppelt, is gesloten, dus het kan niet worden teruggestuurd. Je wijzigingen blijven op dit apparaat bewaard.',
  send_refused:
    '{site} heeft het bestand niet aangenomen. Je wijzigingen blijven op dit apparaat bewaard.',
  send_silent:
    '{site} heeft de ontvangst van het bestand niet bevestigd. Je wijzigingen blijven op dit apparaat bewaard.',
} satisfies Record<keyof typeof en, string>
