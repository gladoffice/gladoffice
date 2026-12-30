// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'Ajuster à la largeur (jusqu’à 100 %)',
  regions: 'Basculer entre la barre supérieure et l’éditeur',
  statusBar: 'Barre d’état',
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
  humFileTitle: 'Mélodie à partir d’un fichier audio',
  humFileNote:
    'La transcription fonctionne bien avec une voix ou un instrument en solo, mais donne de mauvais résultats avec un mixage complet qui inclut l’accompagnement.',
  humFileTooLarge: '{name} dépasse 16 MiB.',
  humFileTooLong:
    '{name} dure plus de 3 minutes. Choisissez un enregistrement plus court d’une seule ligne mélodique.',
  humFileUndecodable:
    'Ce navigateur ne peut pas lire {name}. Convertissez le fichier en WAV ou en FLAC et réessayez.',
  humFileNothing: 'Aucune mélodie détectée dans {name}.',
  humFileFailed: 'Impossible de transcrire {name} : {reason}',
  noteValues: 'Valeurs de notes',
  noteValuesDouble: 'Doubler',
  noteValuesHalve: 'Diviser par deux',
  noteValuesTooShort:
    'Certaines notes sont déjà des quadruples croches (1/64 de ronde), la valeur la plus courte possible. Impossible de diviser les valeurs de notes par deux.',
  noteValuesTuplet:
    'Une division irrégulière franchirait une barre de mesure. Modifiez d’abord cette division.',
  noteValuesRefused: 'Impossible de changer les valeurs de notes ici.',
  refStrip: 'Audio de référence : {name}',
  refDrag: 'Faites glisser l’enregistrement horizontalement pour le caler sur les mesures',
  refMissing: 'L’audio de référence {name} ne se trouve pas sur cet appareil',
  refChoose: 'Choisir un fichier…',
  refNotSame: 'Ce fichier est différent du précédent. Le morceau utilise désormais celui-ci.',
  refListen: 'Écouter',
  refBoth: 'Ensemble',
  refScoreOnly: 'Partition seule',
  refReferenceOnly: 'Référence seule',
  refMute: 'Couper le son de référence',
  refVolume: 'Volume de la référence',
  refBar1: 'La mesure 1 commence ici',
  refDetectTempo: 'Détecter le tempo de l’enregistrement',
  refRemove: 'Supprimer',
  refFailed: 'Impossible d’utiliser l’audio de référence : {reason}',
  stemsTitle: 'Exporter les stems',
  stemsFormat: 'Format',
  stemsMuted: 'Inclure les pistes muettes',
  stemsNote:
    'Un fichier ZIP avec un fichier par piste, tous de même longueur. Le compresseur et le limiteur master sont exclus, afin de pouvoir mixer à nouveau les stems.',
  stemsTooBig:
    'les stems occuperaient environ {gb} Go, et leur fichier ZIP ne peut contenir que 2 Go. Le MP3 est plus léger, et la ligne de commande GladOffice écrit chaque stem dans un fichier distinct',
  stemsLowered:
    'Une piste était trop forte pour son fichier : tous les stems sont donc atténués de {db} dB.',
} satisfies Record<keyof typeof en, string>
