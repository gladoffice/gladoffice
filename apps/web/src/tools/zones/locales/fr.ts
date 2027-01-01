// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  date: 'Date',
  chooseDate: 'Choisir une date',
  previousMonth: 'Mois précédent',
  nextMonth: 'Mois suivant',
  time: 'Heure locale ({city})',
  now: 'Maintenant',
  copy: 'Copier l’heure affichée pour chaque ville',
  add: 'Ajouter une ville, un pays ou une région',
  nothingFound:
    'Aucune ville trouvée. Essayez une ville voisine plus grande, le pays ou la région.',
  yourTime: 'Votre heure locale',
  remove: 'Retirer {city}',
  workingHours: 'Heures de travail, de {from} à {to}',
  everyone: 'Heures de travail communes',
  nobody: 'Aucun créneau ne tombe dans les heures de travail de toutes les villes.',
  forward: 'On avance l’heure de {time} le {date}',
  back: 'On recule l’heure de {time} le {date}',
} satisfies Record<keyof typeof en, string>
