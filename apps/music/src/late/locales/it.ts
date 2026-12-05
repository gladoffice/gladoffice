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
  noteValues: 'Note values',
  noteValuesDouble: 'Double',
  noteValuesHalve: 'Halve',
  noteValuesTooShort:
    'Some notes are already as short as they can be written (64ths), so the note values cannot be halved.',
  noteValuesTuplet: 'A tuplet would cross a bar line. Change the tuplet first.',
  noteValuesRefused: 'The note values cannot be changed here.',
} satisfies Record<keyof typeof en, string>
