// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'An Breite anpassen (bis 100 %)',
  regions: 'Zwischen der oberen Leiste und dem Editor wechseln',
  statusBar: 'Statusleiste',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'Melodie aufnehmen',
  humCountIn: 'Singe nach dem Einzählen: {beats}',
  humRecording: 'Aufnahme läuft. Singe oder summe eine einzelne Melodielinie.',
  humLevel: 'Eingangspegel',
  humStop: 'Stopp',
  humAnalysing: 'Melodie wird erkannt…',
  humSummary: '{notes} Noten in {bars} Takten, gesungen in {key}',
  humPreview: 'Erkannte Noten, Takt für Takt',
  humGrid: 'Raster',
  humEighths: 'Achtel',
  humSixteenths: 'Sechzehntel',
  humOctave: 'Oktave',
  humOctaveDown: 'Eine Oktave tiefer',
  humOctaveUp: 'Eine Oktave höher',
  humAsSung: 'Wie gesungen',
  humAsSungTooltip:
    'Die gesungenen Noten eintragen, ohne sie an die Tonleiter der Tonart anzupassen',
  humToKey: 'In die Tonart der Partitur transponieren ({key})',
  humInsert: 'Einfügen',
  humAgain: 'Erneut aufnehmen',
  humDenied:
    'Der Zugriff auf das Mikrofon wurde verweigert. Erlaube ihn für diese Website in den Website-Einstellungen des Browsers und versuche es erneut.',
  humNoMicrophone: 'Kein Mikrofon gefunden. Schließe eines an und versuche es erneut.',
  humUnsupported: 'Dieser Browser kann nicht über ein Mikrofon aufnehmen.',
  humNothing: 'Keine Melodie erkannt. Singe oder summe etwas lauter, einen Ton nach dem anderen.',
  humFailed: 'Melodie konnte nicht aufgenommen werden: {reason}',
  humFileTitle: 'Melodie aus Audiodatei',
  humFileNote:
    'Die besten Ergebnisse erzielt man mit einer einzelnen Stimme oder einem einzelnen Instrument; bei einem vollständigen Mix mit Begleitung sind die Ergebnisse schlecht.',
  humFileTooLarge: '{name} ist größer als 16 MiB.',
  humFileTooLong:
    '{name} ist länger als 3 Minuten. Wähle eine kürzere Aufnahme mit einer einzelnen Melodielinie.',
  humFileUndecodable:
    'Dieser Browser kann {name} nicht lesen. Wandle die Datei in WAV oder FLAC um und versuche es erneut.',
  humFileNothing: 'In {name} wurde keine Melodie erkannt.',
  humFileFailed: '{name} konnte nicht transkribiert werden: {reason}',
  noteValues: 'Notenwerte',
  noteValuesDouble: 'Verdoppeln',
  noteValuesHalve: 'Halbieren',
  noteValuesTooShort:
    'Einige Noten haben bereits den kürzesten darstellbaren Wert (64stel). Die Notenwerte lassen sich daher nicht halbieren.',
  noteValuesTuplet:
    'Eine N-Tole würde über einen Taktstrich hinausreichen. Ändern Sie zuerst die N-Tole.',
  noteValuesRefused: 'Die Notenwerte lassen sich hier nicht ändern.',
  refStrip: 'Referenzaufnahme: {name}',
  refDrag: 'Aufnahme seitlich ziehen, um sie an den Takten auszurichten',
  refMissing: 'Die Referenzaufnahme {name} ist nicht auf diesem Gerät',
  refChoose: 'Datei auswählen…',
  refNotSame: 'Dies ist eine andere Datei als zuvor. Das Lied verwendet jetzt diese Datei.',
  refListen: 'Anhören',
  refBoth: 'Beides',
  refScoreOnly: 'Nur Partitur',
  refReferenceOnly: 'Nur Referenzaufnahme',
  refMute: 'Referenzaufnahme stumm',
  refVolume: 'Lautstärke der Referenzaufnahme',
  refBar1: 'Hier beginnt Takt 1',
  refDetectTempo: 'Tempo der Aufnahme erkennen',
  refRemove: 'Entfernen',
  refFailed: 'Die Referenzaufnahme konnte nicht verwendet werden: {reason}',
  stemsTitle: 'Stems exportieren',
  stemsFormat: 'Format',
  stemsMuted: 'Stummgeschaltete Spuren einschließen',
  stemsNote:
    'Eine ZIP-Datei mit einer Datei pro Spur, alle gleich lang. Master-Kompressor und -Limiter werden ausgelassen, damit die Stems neu abgemischt werden können.',
  stemsTooBig:
    'die Stems würden etwa {gb} GB belegen, ihre ZIP-Datei kann aber nur 2 GB fassen. MP3 ist kleiner, und die GladOffice-Befehlszeile schreibt jeden Stem als eigene Datei',
  stemsLowered: 'Eine Spur war zu laut für ihre Datei, daher sind alle Stems um {db} dB leiser.',
} satisfies Record<keyof typeof en, string>
