// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Achtergrond verwijderen',
  method: 'Methode',
  oneClick: 'Met één klik verwijderen',
  byColor: 'Op kleur',
  original: 'Origineel',
  result: 'Resultaat',
  firstUse: 'Eenmalige download van ongeveer {size}',
  downloading: 'Downloaden… {percent}%',
  finding: 'Onderwerp zoeken…',
  failed: '‘Met één klik verwijderen’ werkt niet op dit apparaat. Probeer ‘Op kleur’.',
  cannotChange: 'Deze afbeelding kan hier niet worden gewijzigd.',
  colorToRemove: 'Te verwijderen kleur',
  clickColor: 'Klik op de kleur die u wilt verwijderen',
  tolerance: 'Tolerantie',
  fromEdges: 'Alleen waar de kleur de randen raakt',
  apply: 'Toepassen',
  cancel: 'Annuleren',
  close: 'Sluiten',
} satisfies Record<keyof typeof en, string>
