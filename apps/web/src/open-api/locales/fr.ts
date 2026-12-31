// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  openIdle:
    'Cette page ouvre les fichiers que d’autres sites web envoient à GladOffice. Aucun site n’en envoie pour le moment.',
  openHome: 'Accéder à GladOffice',
  openWaiting: 'En attente du fichier de {site}…',
  openAsk: '{site} veut ouvrir {name} dans GladOffice',
  openAskMore:
    'Le fichier s’ouvre sur cet appareil. Lorsque vous l’enregistrez dans GladOffice, le fichier modifié est renvoyé à {site}.',
  openOpen: 'Ouvrir',
  openCancel: 'Annuler',
  openDone: 'Terminé. Vous pouvez fermer cet onglet.',
  openKeep: 'Gardez cet onglet ouvert pendant la modification',
  openKeepMore:
    '{name} s’est ouvert dans un nouvel onglet. Lorsque vous l’y enregistrez, il est renvoyé à {site} par cet onglet.',
  openAgain: 'Rouvrir',
  openDownloadAsk: 'Télécharger {name} depuis {site} et l’ouvrir dans GladOffice ?',
  openDownloadMore:
    '{site} voit que vous téléchargez le fichier. Vos modifications ne lui sont pas renvoyées.',
  openDownload: 'Télécharger',
  openLoading: 'Téléchargement de {name} depuis {site}…',
  openReady: '{name} est téléchargé',
  openKeepHere: '{name} s’est ouvert dans un nouvel onglet. Vous pouvez fermer celui-ci.',
  openFailed:
    'Impossible de télécharger {name}. Il n’existe peut-être plus, ou {site} n’autorise pas les autres sites web à le lire.',
  openTryAgain: 'Réessayer',
  sentGone: 'Le fichier n’est plus là. Ouvrez-le de nouveau depuis le site web.',
  sentSavesBack: 'L’enregistrement de {name} le renvoie à {site}.',
  send_closed:
    'L’onglet qui relie ce fichier à {site} est fermé : il ne peut donc pas être renvoyé. Vos modifications sont conservées sur cet appareil.',
  send_refused:
    '{site} n’a pas accepté le fichier. Vos modifications sont conservées sur cet appareil.',
  send_silent:
    '{site} n’a pas confirmé la réception du fichier. Vos modifications sont conservées sur cet appareil.',
} satisfies Record<keyof typeof en, string>
