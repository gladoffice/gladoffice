// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Hintergrund entfernen',
  method: 'Methode',
  oneClick: 'Mit einem Klick entfernen',
  byColor: 'Nach Farbe',
  original: 'Original',
  result: 'Ergebnis',
  firstUse: 'Lädt einmalig etwa {size} herunter',
  downloading: 'Wird heruntergeladen… {percent}%',
  finding: 'Motiv wird erkannt…',
  failed: '„Mit einem Klick entfernen“ funktioniert auf diesem Gerät nicht. Versuche „Nach Farbe“.',
  cannotChange: 'Dieses Bild kann hier nicht geändert werden.',
  colorToRemove: 'Zu entfernende Farbe',
  clickColor: 'Auf die zu entfernende Farbe klicken',
  tolerance: 'Toleranz',
  fromEdges: 'Nur dort, wo sie die Ränder berührt',
  apply: 'Anwenden',
  cancel: 'Abbrechen',
  close: 'Schließen',
} satisfies Record<keyof typeof en, string>
