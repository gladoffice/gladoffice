// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'Adatta alla larghezza (fino al 100%)',
  regions: 'Sposta il focus tra la barra superiore e l’editor',
  statusBar: 'Barra di stato',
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
  humFileTitle: 'Melodia da file audio',
  humFileNote:
    'La trascrizione riesce meglio con una sola voce o un solo strumento. Con un mix completo che include anche l’accompagnamento i risultati sono poco precisi.',
  humFileTooLarge: '{name} supera i 16 MiB.',
  humFileTooLong:
    '{name} dura più di 3 minuti. Scegli una registrazione più breve con una sola linea melodica.',
  humFileUndecodable:
    'Questo browser non riesce a leggere {name}. Converti il file in WAV o FLAC e riprova.',
  humFileNothing: 'Non è stata rilevata alcuna melodia in {name}.',
  humFileFailed: 'Impossibile trascrivere {name}: {reason}',
  noteValues: 'Valori delle note',
  noteValuesDouble: 'Raddoppia',
  noteValuesHalve: 'Dimezza',
  noteValuesTooShort:
    'Alcune note hanno già il valore minimo scrivibile (semibiscrome, 1/64), quindi non è possibile dimezzare i valori delle note.',
  noteValuesTuplet:
    'Un gruppo irregolare oltrepasserebbe una stanghetta di battuta. Modifica prima il gruppo.',
  noteValuesRefused: 'Qui non è possibile modificare i valori delle note.',
  refStrip: 'Audio di riferimento {name}',
  refDrag: 'Trascina in orizzontale per allineare la registrazione alle battute',
  refMissing: 'L’audio di riferimento {name} non è su questo dispositivo',
  refChoose: 'Scegli file…',
  refNotSame: 'Il file è diverso da quello precedente. Ora il brano usa il nuovo file.',
  refListen: 'Ascolta',
  refBoth: 'Entrambi',
  refScoreOnly: 'Solo spartito',
  refReferenceOnly: 'Solo riferimento',
  refMute: 'Silenzia riferimento',
  refVolume: 'Volume del riferimento',
  refBar1: 'La battuta 1 inizia qui',
  refDetectTempo: 'Rileva il tempo dalla registrazione',
  refRemove: 'Rimuovi',
  refFailed: 'Impossibile usare l’audio di riferimento: {reason}',
  stemsTitle: 'Esporta stem',
  stemsFormat: 'Formato',
  stemsMuted: 'Includi le tracce disattivate',
  stemsNote:
    'Un file ZIP con un file per traccia, tutti della stessa durata. Il compressore e il limitatore master sono esclusi, così gli stem possono essere mixati di nuovo.',
  stemsTooBig:
    'gli stem occuperebbero circa {gb} GB e il loro ZIP può contenere 2 GB. MP3 occupa meno spazio e la riga di comando di GladOffice scrive ogni stem in un file separato',
  stemsLowered:
    'Il volume di una traccia era troppo alto per il suo file, quindi tutti gli stem sono stati abbassati di {db} dB.',
} satisfies Record<keyof typeof en, string>
