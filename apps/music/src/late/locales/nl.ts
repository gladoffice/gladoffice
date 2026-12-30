// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'Aanpassen aan breedte (tot 100 %)',
  regions: 'Wisselen tussen de bovenbalk en de editor',
  statusBar: 'Statusbalk',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'Melodie opnemen',
  humCountIn: 'Zing na het intellen: {beats}',
  humRecording: 'Opname loopt. Zing of neurie één melodielijn.',
  humLevel: 'Ingangsniveau',
  humStop: 'Stoppen',
  humAnalysing: 'Naar de melodie luisteren…',
  humSummary: '{notes} noten in {bars} maten, gezongen in {key}',
  humPreview: 'De herkende noten per maat',
  humGrid: 'Raster',
  humEighths: 'Achtste noten',
  humSixteenths: 'Zestiende noten',
  humOctave: 'Octaaf',
  humOctaveDown: 'Octaaf lager',
  humOctaveUp: 'Octaaf hoger',
  humAsSung: 'Zoals gezongen',
  humAsSungTooltip:
    'De noten noteren zoals ze zijn gezongen, zonder ze aan te passen aan de toonladder van de toonsoort',
  humToKey: 'Transponeren naar de toonsoort van de partituur ({key})',
  humInsert: 'Invoegen',
  humAgain: 'Opnieuw opnemen',
  humDenied:
    'Toegang tot de microfoon is geweigerd. Geef deze site toegang via de site-instellingen van de browser en probeer het opnieuw.',
  humNoMicrophone: 'Geen microfoon gevonden. Sluit een microfoon aan en probeer het opnieuw.',
  humUnsupported: 'Deze browser kan geen geluid opnemen via een microfoon.',
  humNothing: 'Geen melodie herkend. Zing of neurie iets harder, één noot tegelijk.',
  humFailed: 'Opnemen van de melodie mislukt: {reason}',
  humFileTitle: 'Melodie uit audiobestand',
  humFileNote:
    'Dit werkt het best met één stem of instrument; een volledige mix met begeleiding geeft slechte resultaten.',
  humFileTooLarge: '{name} is groter dan 16 MiB.',
  humFileTooLong: '{name} duurt langer dan 3 minuten. Kies een kortere opname met één melodielijn.',
  humFileUndecodable:
    'Deze browser kan {name} niet lezen. Zet het bestand om naar WAV of FLAC en probeer het opnieuw.',
  humFileNothing: 'Er is geen melodie herkend in {name}.',
  humFileFailed: 'De melodie uit {name} kon niet worden genoteerd: {reason}',
  noteValues: 'Nootwaarden',
  noteValuesDouble: 'Verdubbelen',
  noteValuesHalve: 'Halveren',
  noteValuesTooShort:
    'Sommige noten hebben al de kortste nootwaarde die kan worden genoteerd (64ste noten). De nootwaarden kunnen daarom niet worden gehalveerd.',
  noteValuesTuplet:
    'Een antimetrische figuur zou over een maatstreep lopen. Pas eerst die figuur aan.',
  noteValuesRefused: 'De nootwaarden kunnen hier niet worden gewijzigd.',
  refStrip: 'Referentieopname {name}',
  refDrag: 'Sleep horizontaal om de opname uit te lijnen met de maatstrepen',
  refMissing: 'De referentieopname {name} staat niet op dit apparaat',
  refChoose: 'Bestand kiezen…',
  refNotSame: 'Dit is een ander bestand dan voorheen. Het stuk gebruikt nu het nieuwe bestand.',
  refListen: 'Luisteren',
  refBoth: 'Beide',
  refScoreOnly: 'Alleen partituur',
  refReferenceOnly: 'Alleen referentie',
  refMute: 'Referentie dempen',
  refVolume: 'Referentievolume',
  refBar1: 'Maat 1 begint hier',
  refDetectTempo: 'Tempo van de opname bepalen',
  refRemove: 'Verwijderen',
  refFailed: 'De referentieopname kon niet worden gebruikt: {reason}',
  stemsTitle: 'Stems exporteren',
  stemsFormat: 'Indeling',
  stemsMuted: 'Gedempte sporen opnemen',
  stemsNote:
    'Een ZIP-bestand met één bestand per spoor, allemaal even lang. De mastercompressor en -limiter worden weggelaten, zodat de stems opnieuw kunnen worden gemixt.',
  stemsTooBig:
    'de stems zouden ongeveer {gb} GB in beslag nemen en hun ZIP-bestand kan 2 GB bevatten. MP3 is kleiner, en de opdrachtregel van GladOffice schrijft elke stem als afzonderlijk bestand',
  stemsLowered:
    'Een spoor was te luid voor het bestand, dus alle stems zijn {db} dB zachter gemaakt.',
} satisfies Record<keyof typeof en, string>
