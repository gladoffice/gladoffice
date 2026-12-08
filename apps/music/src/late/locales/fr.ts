// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'Ajuster à la largeur (jusqu’à 100 %)',
  regions: 'Basculer entre la barre supérieure et l’éditeur',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'Enregistrer une mélodie',
  humCountIn: 'Chantez après le décompte : {beats}',
  humRecording: 'Enregistrement en cours. Chantez ou fredonnez une seule ligne mélodique.',
  humLevel: 'Niveau d’entrée',
  humStop: 'Arrêter',
  humAnalysing: 'Écoute de la mélodie…',
  humSummary: '{notes} notes sur {bars} mesures, en {key}',
  humPreview: 'Notes entendues, mesure par mesure',
  humGrid: 'Grille',
  humEighths: 'Croches',
  humSixteenths: 'Doubles croches',
  humOctave: 'Octave',
  humOctaveDown: 'Une octave plus bas',
  humOctaveUp: 'Une octave plus haut',
  humAsSung: 'Tel que chanté',
  humAsSungTooltip:
    'Inscrire les notes telles qu’elles ont été chantées, sans les ramener aux notes de la gamme',
  humToKey: 'Transposer dans la tonalité de la partition ({key})',
  humInsert: 'Insérer',
  humAgain: 'Enregistrer à nouveau',
  humDenied:
    'L’accès au microphone a été refusé. Autorisez-le dans les paramètres du navigateur pour ce site, puis réessayez.',
  humNoMicrophone: 'Aucun microphone détecté. Branchez-en un, puis réessayez.',
  humUnsupported: 'Ce navigateur ne permet pas d’enregistrer le son du microphone.',
  humNothing: 'Aucune mélodie détectée. Chantez ou fredonnez un peu plus fort, une note à la fois.',
  humFailed: 'Impossible d’enregistrer la mélodie : {reason}',
  humFileTitle: 'Melody from audio file',
  humFileNote:
    'Works best for a single voice or instrument; a full mix with accompaniment gives poor results.',
  humFileTooLarge: '{name} is larger than 16 MiB.',
  humFileTooLong: '{name} is longer than 3 minutes. Choose a shorter recording of one melody line.',
  humFileUndecodable: 'This browser cannot read {name}. Convert it to WAV or FLAC and try again.',
  humFileNothing: 'No melody was heard in {name}.',
  humFileFailed: '{name} could not be transcribed: {reason}',
  noteValues: 'Valeurs de notes',
  noteValuesDouble: 'Doubler',
  noteValuesHalve: 'Diviser par deux',
  noteValuesTooShort:
    'Certaines notes sont déjà des quadruples croches (1/64 de ronde), la valeur la plus courte possible. Impossible de diviser les valeurs de notes par deux.',
  noteValuesTuplet:
    'Une division irrégulière franchirait une barre de mesure. Modifiez d’abord cette division.',
  noteValuesRefused: 'Impossible de changer les valeurs de notes ici.',
} satisfies Record<keyof typeof en, string>
