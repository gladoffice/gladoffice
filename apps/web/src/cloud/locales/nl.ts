// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  cloudGoOnAsk: 'Google Drive wordt geopend in een apart venster.',
  cloudGoOn: 'Doorgaan',
  cloudWaiting: 'Ga verder in het Google-venster. Zodra je klaar bent, sluit het vanzelf.',
  cloudWaitingBrowser: 'Go on in your browser. When you are done there, come back here.',
  cloudOpenAgain: 'Venster opnieuw openen',
  cloudWindowDone: 'Klaar. Je kunt dit venster sluiten.',
  cloudSaveWhere: 'Waar in Google Drive wil je het bestand opslaan?',
  cloudMyDrive: 'Mijn Drive',
  cloudChooseFolder: 'Map kiezen…',
  cloudChanged:
    '{name} is in Google Drive gewijzigd sinds je het bestand hier hebt geopend. Wil je het vervangen door jouw versie of je versie als kopie opslaan?',
  cloudSaveCopy: 'Opslaan als kopie',
  cloudKept: 'Je wijzigingen blijven op dit apparaat bewaard.',
  cloudError_offline: 'Google Drive is niet bereikbaar. Controleer je verbinding.',
  'cloudError_signed-out': 'Google Drive heeft de aanmelding geweigerd.',
  cloudError_gone:
    'Het bestand staat niet meer in Google Drive of je kunt het met dit Google-account niet openen.',
  cloudError_denied: 'Google Drive staat deze actie niet toe voor dit bestand of deze map.',
  cloudError_busy: 'Google Drive is bezet. Probeer het over een paar minuten opnieuw.',
  cloudError_full: 'Er is geen opslagruimte meer vrij in deze Google Drive.',
  'cloudError_google-format':
    'Dit is een Google-document. Download het in Google Drive als Office-bestand en open dat bestand.',
  'cloudError_too-large':
    'In deze browser kun je geen bestanden groter dan 5 MB opslaan in Google Drive.',
  cloudError_unconfirmed: 'Google Drive heeft niet bevestigd dat het hele bestand is ontvangen.',
  cloudError_failed: 'Google Drive heeft een fout gemeld.',
} satisfies Record<keyof typeof en, string>
