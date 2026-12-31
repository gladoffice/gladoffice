// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'Přizpůsobit šířce (max. 100 %)',
  regions: 'Přepnout mezi horní lištou a editorem',
  statusBar: 'Stavový řádek',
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
  humFileTitle: 'Melodie ze zvukového souboru',
  humFileNote:
    'Přepis funguje nejlépe u jediného hlasu nebo nástroje; u celého mixu s doprovodem bývají výsledky špatné.',
  humFileTooLarge: 'Soubor {name} je větší než 16 MiB.',
  humFileTooLong:
    'Nahrávka {name} je delší než 3 minuty. Vyberte kratší nahrávku jedné melodické linky.',
  humFileUndecodable:
    'Tento prohlížeč nedokáže přečíst soubor {name}. Převeďte ho do formátu WAV nebo FLAC a zkuste to znovu.',
  humFileNothing: 'V souboru {name} se nepodařilo rozpoznat melodii.',
  humFileFailed: 'Nahrávku {name} se nepodařilo přepsat do not: {reason}',
  noteValues: 'Notové hodnoty',
  noteValuesDouble: 'Zdvojnásobit',
  noteValuesHalve: 'Zkrátit na polovinu',
  noteValuesTooShort:
    'Některé noty už mají nejkratší zapisovatelnou hodnotu (1/64), takže notové hodnoty nelze zkrátit na polovinu.',
  noteValuesTuplet:
    'Nepravidelná rytmická skupina by přesáhla taktovou čáru. Nejprve upravte tuto skupinu.',
  noteValuesRefused: 'Zde nelze změnit notové hodnoty.',
  refStrip: 'Referenční nahrávka {name}',
  refDrag: 'Přetažením do strany posunete nahrávku vůči taktům',
  refMissing: 'Referenční nahrávka {name} není v tomto zařízení',
  refChoose: 'Vybrat soubor…',
  refNotSame: 'Tento soubor se liší od předchozího. Skladba teď používá tento nový soubor.',
  refListen: 'Poslouchat',
  refBoth: 'Obojí',
  refScoreOnly: 'Pouze partitura',
  refReferenceOnly: 'Pouze referenční nahrávka',
  refMute: 'Ztlumit referenční nahrávku',
  refVolume: 'Hlasitost referenční nahrávky',
  refBar1: 'Zde začíná takt 1',
  refDetectTempo: 'Zjistit tempo z nahrávky',
  refRemove: 'Odebrat',
  refFailed: 'Referenční nahrávku se nepodařilo použít: {reason}',
  stemsTitle: 'Exportovat stemy',
  stemsFormat: 'Formát',
  stemsMuted: 'Zahrnout ztlumené stopy',
  stemsNote:
    'Soubor ZIP s jedním souborem pro každou stopu, všechny stejně dlouhé. Kompresor a limitér hlavního výstupu se vynechají, aby bylo možné stemy znovu smíchat.',
  stemsTooBig:
    'stemy by zabraly asi {gb} GB a jejich ZIP pojme 2 GB. MP3 je menší a příkazový řádek GladOffice zapíše každý stem jako samostatný soubor',
  stemsLowered:
    'Některá stopa byla pro svůj soubor příliš hlasitá, proto jsou všechny stemy o {db} dB tišší.',
} satisfies Record<keyof typeof en, string>
