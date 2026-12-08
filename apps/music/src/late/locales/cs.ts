// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'Přizpůsobit šířce (max. 100 %)',
  regions: 'Přepnout mezi horní lištou a editorem',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'Nahrát melodii',
  humCountIn: 'Začněte zpívat po odpočtu: {beats}',
  humRecording: 'Nahrávání. Zazpívejte nebo zabroukejte jednu melodickou linku.',
  humLevel: 'Vstupní úroveň',
  humStop: 'Zastavit',
  humAnalysing: 'Rozpoznávání melodie…',
  humSummary: 'Počet not: {notes}, počet taktů: {bars}, tónina zpěvu: {key}',
  humPreview: 'Rozpoznané noty po jednotlivých taktech',
  humGrid: 'Mřížka',
  humEighths: 'Osminy',
  humSixteenths: 'Šestnáctiny',
  humOctave: 'Oktáva',
  humOctaveDown: 'O oktávu níž',
  humOctaveUp: 'O oktávu výš',
  humAsSung: 'Podle zpěvu',
  humAsSungTooltip: 'Zapsat noty tak, jak byly zazpívány, bez posunu na tóny stupnice dané tóniny',
  humToKey: 'Transponovat do tóniny partitury ({key})',
  humInsert: 'Vložit',
  humAgain: 'Nahrát znovu',
  humDenied:
    'Přístup k mikrofonu byl zamítnut. V nastavení prohlížeče povolte tomuto webu používat mikrofon a zkuste to znovu.',
  humNoMicrophone: 'Mikrofon nebyl nalezen. Připojte ho a zkuste to znovu.',
  humUnsupported: 'V tomto prohlížeči nelze nahrávat z mikrofonu.',
  humNothing:
    'Žádná melodie nebyla rozpoznána. Zazpívejte nebo zabroukejte trochu hlasitěji, tón po tónu.',
  humFailed: 'Melodii se nepodařilo nahrát: {reason}',
  humFileTitle: 'Melody from audio file',
  humFileNote:
    'Works best for a single voice or instrument; a full mix with accompaniment gives poor results.',
  humFileTooLarge: '{name} is larger than 16 MiB.',
  humFileTooLong: '{name} is longer than 3 minutes. Choose a shorter recording of one melody line.',
  humFileUndecodable: 'This browser cannot read {name}. Convert it to WAV or FLAC and try again.',
  humFileNothing: 'No melody was heard in {name}.',
  humFileFailed: '{name} could not be transcribed: {reason}',
  noteValues: 'Notové hodnoty',
  noteValuesDouble: 'Zdvojnásobit',
  noteValuesHalve: 'Zkrátit na polovinu',
  noteValuesTooShort:
    'Některé noty už mají nejkratší zapisovatelnou hodnotu (1/64), takže notové hodnoty nelze zkrátit na polovinu.',
  noteValuesTuplet:
    'Nepravidelná rytmická skupina by přesáhla taktovou čáru. Nejprve upravte tuto skupinu.',
  noteValuesRefused: 'Zde nelze změnit notové hodnoty.',
} satisfies Record<keyof typeof en, string>
