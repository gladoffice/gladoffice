// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'Adatta alla larghezza (fino al 100%)',
  regions: 'Sposta il focus tra la barra superiore e l’editor',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'Registra melodia',
  humCountIn: 'Canta dopo il conteggio iniziale: {beats}',
  humRecording: 'Registrazione in corso. Canta o canticchia una sola linea melodica.',
  humLevel: 'Livello di ingresso',
  humStop: 'Ferma',
  humAnalysing: 'Ascolto della melodia…',
  humSummary: '{notes} note in {bars} battute, cantate in {key}',
  humPreview: 'Le note rilevate, battuta per battuta',
  humGrid: 'Griglia',
  humEighths: 'Crome',
  humSixteenths: 'Semicrome',
  humOctave: 'Ottava',
  humOctaveDown: 'Un’ottava sotto',
  humOctaveUp: 'Un’ottava sopra',
  humAsSung: 'Come cantata',
  humAsSungTooltip:
    'Trascrivi le note come le hai cantate, senza adattarle alla scala della tonalità',
  humToKey: 'Trasponi nella tonalità dello spartito ({key})',
  humInsert: 'Inserisci',
  humAgain: 'Registra di nuovo',
  humDenied:
    'L’accesso al microfono è stato negato. Consentilo per questo sito nelle impostazioni del browser, poi riprova.',
  humNoMicrophone: 'Nessun microfono trovato. Collegane uno e riprova.',
  humUnsupported: 'Questo browser non può registrare dal microfono.',
  humNothing:
    'Non è stata rilevata alcuna melodia. Canta o canticchia un po’ più forte, una nota alla volta.',
  humFailed: 'Impossibile registrare la melodia: {reason}',
  humFileTitle: 'Melody from audio file',
  humFileNote:
    'Works best for a single voice or instrument; a full mix with accompaniment gives poor results.',
  humFileTooLarge: '{name} is larger than 16 MiB.',
  humFileTooLong: '{name} is longer than 3 minutes. Choose a shorter recording of one melody line.',
  humFileUndecodable: 'This browser cannot read {name}. Convert it to WAV or FLAC and try again.',
  humFileNothing: 'No melody was heard in {name}.',
  humFileFailed: '{name} could not be transcribed: {reason}',
  noteValues: 'Valori delle note',
  noteValuesDouble: 'Raddoppia',
  noteValuesHalve: 'Dimezza',
  noteValuesTooShort:
    'Alcune note hanno già il valore minimo scrivibile (semibiscrome, 1/64), quindi non è possibile dimezzare i valori delle note.',
  noteValuesTuplet:
    'Un gruppo irregolare oltrepasserebbe una stanghetta di battuta. Modifica prima il gruppo.',
  noteValuesRefused: 'Qui non è possibile modificare i valori delle note.',
} satisfies Record<keyof typeof en, string>
