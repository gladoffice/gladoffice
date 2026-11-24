// SPDX-License-Identifier: Apache-2.0
import type { OptimizeKey } from './en'

export default {
  'export.optimize.notice':
    'Een kleiner, gewoon SVG-bestand voor het web. Als je het opnieuw opent, ontbreken de tijdlijn, botten en laagnamen.',
  'export.optimize.precision': 'Precisie',
  'export.optimize.precisionHint':
    'Aantal decimalen in coördinaten en afmetingen. Minder decimalen verkleinen het bestand, maar bij te weinig decimalen verschuiven punten zichtbaar.',
  'export.optimize.transformPrecision': 'Precisie van transformaties',
  'export.optimize.transformPrecisionHint': 'Aantal decimalen in transformaties en padmatrices.',
  'export.optimize.multipass': 'Herhaald optimaliseren',
  'export.optimize.multipassHint':
    'Herhaalt de optimalisatie totdat het bestand niet verder krimpt.',
  'export.optimize.pretty': 'Leesbare opmaak',
  'export.optimize.prettyHint':
    'Laat de markup inspringen voor betere leesbaarheid. Het bestand wordt hierdoor groter.',
  'export.optimize.indent': 'Inspringing',
  'export.optimize.advanced': 'Geavanceerd',
  'export.optimize.reset': 'Standaardwaarden herstellen',
  'export.optimize.info': 'Over {option}',
  'export.optimize.group.document': 'Document',
  'export.optimize.group.ids': 'ID’s',
  'export.optimize.group.numbers': 'Getallen en paden',
  'export.optimize.group.colours': 'Kleuren',
  'export.optimize.group.styles': 'Stijlen',
  'export.optimize.group.structure': 'Structuur',
  'export.optimize.group.attributes': 'Attributen',
  'export.optimize.plugin.removeDoctype': 'Doctype verwijderen',
  'export.optimize.plugin.removeDoctypeHint':
    'Verwijdert de regel <!DOCTYPE>, die SVG niet nodig heeft.',
  'export.optimize.plugin.removeXMLProcInst': 'XML-declaratie verwijderen',
  'export.optimize.plugin.removeXMLProcInstHint': 'Verwijdert de regel <?xml …?> bovenaan.',
  'export.optimize.plugin.removeComments': 'Opmerkingen verwijderen',
  'export.optimize.plugin.removeCommentsHint': 'Verwijdert <!-- comments -->.',
  'export.optimize.plugin.removeMetadata': 'Metadata verwijderen',
  'export.optimize.plugin.removeMetadataHint':
    'Verwijdert <metadata>-elementen met gegevens over de herkomst en licentie.',
  'export.optimize.plugin.removeEditorsNSData': 'Editorgegevens verwijderen',
  'export.optimize.plugin.removeEditorsNSDataHint':
    'Verwijdert attributen en elementen die Inkscape, Illustrator en andere editors voor eigen gebruik toevoegen.',
  'export.optimize.plugin.removeTitle': 'Titel verwijderen',
  'export.optimize.plugin.removeTitleHint':
    'Verwijdert <title>. Behoud de titel voor toegankelijke afbeeldingen, want schermlezers en tooltips gebruiken die.',
  'export.optimize.plugin.removeDesc': 'Lege beschrijvingen verwijderen',
  'export.optimize.plugin.removeDescHint':
    'Verwijdert <desc>-elementen die leeg zijn of alleen vermelden welke app het bestand heeft gemaakt.',
  'export.optimize.plugin.removeDimensions': 'Breedte en hoogte verwijderen',
  'export.optimize.plugin.removeDimensionsHint':
    'Verwijdert de breedte en hoogte en behoudt de viewBox, zodat de afbeelding meeschaalt met de container.',
  'export.optimize.plugin.removeViewBox': 'viewBox verwijderen',
  'export.optimize.plugin.removeViewBoxHint':
    'Verwijdert de viewBox als die overeenkomt met de breedte en hoogte. De afbeelding schaalt dan niet meer mee.',
  'export.optimize.plugin.cleanupIds': 'ID’s verkorten',
  'export.optimize.plugin.cleanupIdsHint':
    'Verkort ID’s en verwijdert ongebruikte ID’s. ID’s die een stijlblad of script mogelijk gebruikt, blijven behouden.',
  'export.optimize.plugin.cleanupNumericValues': 'Getallen afronden',
  'export.optimize.plugin.cleanupNumericValuesHint':
    'Rondt getallen af op het ingestelde aantal decimalen en laat standaardeenheden zoals px weg.',
  'export.optimize.plugin.cleanupListOfValues': 'Getallenlijsten afronden',
  'export.optimize.plugin.cleanupListOfValuesHint':
    'Rondt ook getallen af in puntenlijsten, de viewBox en lijsten met streeplengtes.',
  'export.optimize.plugin.convertPathData': 'Padgegevens verkorten',
  'export.optimize.plugin.convertPathDataHint':
    'Schrijft padgegevens met relatieve en kortere opdrachten en rondt de waarden af op het ingestelde aantal decimalen.',
  'export.optimize.plugin.convertTransform': 'Transformaties verkorten',
  'export.optimize.plugin.convertTransformHint':
    'Voegt lijsten met transformaties samen en verkort ze.',
  'export.optimize.plugin.convertShapeToPath': 'Vormen naar paden',
  'export.optimize.plugin.convertShapeToPathHint':
    'Zet rechthoeken, lijnen en veelhoeken om in paden. Standaard uit, omdat geanimeerde vormen anders niet meer bewegen.',
  'export.optimize.plugin.convertEllipseToCircle': 'Ellipsen naar cirkels',
  'export.optimize.plugin.convertEllipseToCircleHint':
    'Schrijft een ellips met gelijke stralen als cirkel.',
  'export.optimize.plugin.mergePaths': 'Paden samenvoegen',
  'export.optimize.plugin.mergePathsHint':
    'Voegt aangrenzende paden die er hetzelfde uitzien samen tot één pad.',
  'export.optimize.plugin.convertColors': 'Kleurcodes verkorten',
  'export.optimize.plugin.convertColorsHint':
    'Schrijft kleuren zo kort mogelijk, bijvoorbeeld als #f00.',
  'export.optimize.plugin.convertOneStopGradients': 'Verloop met één stop naar kleur',
  'export.optimize.plugin.convertOneStopGradientsHint':
    'Vervangt een verloop met één stop door de kleur van die stop.',
  'export.optimize.plugin.mergeStyles': 'Stijlelementen samenvoegen',
  'export.optimize.plugin.mergeStylesHint':
    'Voegt meerdere <style>-elementen samen tot één element.',
  'export.optimize.plugin.inlineStyles': 'Stijlen in elementen opnemen',
  'export.optimize.plugin.inlineStylesHint':
    'Verplaatst CSS-regels die op één element van toepassing zijn naar het style-attribuut van dat element. Standaard uit, omdat het uiterlijk van de tekening kan veranderen.',
  'export.optimize.plugin.minifyStyles': 'Stijlen inkorten',
  'export.optimize.plugin.minifyStylesHint':
    'Verkort CSS in <style>-elementen en style-attributen. Animaties blijven behouden.',
  'export.optimize.plugin.convertStyleToAttrs': 'Stijlen naar attributen',
  'export.optimize.plugin.convertStyleToAttrsHint':
    'Schrijft stijleigenschappen als attributen waar dat korter is.',
  'export.optimize.plugin.collapseGroups': 'Overbodige groepen opheffen',
  'export.optimize.plugin.collapseGroupsHint':
    'Verwijdert groepen die niets toevoegen. Standaard uit, omdat animaties van personages met botten hierdoor niet meer werken.',
  'export.optimize.plugin.moveElemsAttrsToGroup': 'Gedeelde attributen naar groepen',
  'export.optimize.plugin.moveElemsAttrsToGroupHint':
    'Verplaatst attributen die alle onderliggende elementen delen naar hun groep.',
  'export.optimize.plugin.moveGroupAttrsToElems': 'Groepstransformaties naar kindelementen',
  'export.optimize.plugin.moveGroupAttrsToElemsHint':
    'Verplaatst een groepstransformatie naar de paden in die groep.',
  'export.optimize.plugin.removeHiddenElems': 'Verborgen elementen verwijderen',
  'export.optimize.plugin.removeHiddenElemsHint':
    'Verwijdert onzichtbare elementen. Standaard uit, omdat ook vormen verdwijnen die tijdens de animatie geleidelijk zichtbaar worden.',
  'export.optimize.plugin.removeEmptyContainers': 'Lege groepen verwijderen',
  'export.optimize.plugin.removeEmptyContainersHint':
    'Verwijdert lege groepen en andere lege containers.',
  'export.optimize.plugin.removeUselessDefs': 'Ongebruikte definities verwijderen',
  'export.optimize.plugin.removeUselessDefsHint':
    'Verwijdert verlopen, patronen en andere definities die nergens worden gebruikt.',
  'export.optimize.plugin.removeEmptyText': 'Lege tekst verwijderen',
  'export.optimize.plugin.removeEmptyTextHint': 'Verwijdert tekstelementen zonder tekst.',
  'export.optimize.plugin.sortDefsChildren': 'Definities sorteren',
  'export.optimize.plugin.sortDefsChildrenHint':
    'Sorteert de definities zodat het bestand bij compressie kleiner wordt.',
  'export.optimize.plugin.cleanupAttrs': 'Witruimte in attributen opschonen',
  'export.optimize.plugin.cleanupAttrsHint':
    'Verwijdert regeleinden en overtollige spaties uit attribuutwaarden.',
  'export.optimize.plugin.removeDeprecatedAttrs': 'Verouderde attributen verwijderen',
  'export.optimize.plugin.removeDeprecatedAttrsHint':
    'Verwijdert attributen die SVG niet meer definieert, mits ze geen effect hebben.',
  'export.optimize.plugin.removeUnknownsAndDefaults':
    'Onbekende attributen en standaardwaarden verwijderen',
  'export.optimize.plugin.removeUnknownsAndDefaultsHint':
    'Verwijdert attributen die SVG niet kent of die op hun standaardwaarde staan.',
  'export.optimize.plugin.removeNonInheritableGroupAttrs':
    'Overbodige groepsattributen verwijderen',
  'export.optimize.plugin.removeNonInheritableGroupAttrsHint':
    'Verwijdert attributen die de onderliggende elementen niet van hun groep kunnen erven.',
  'export.optimize.plugin.removeUselessStrokeAndFill':
    'Overbodige lijn- en vulinstellingen verwijderen',
  'export.optimize.plugin.removeUselessStrokeAndFillHint':
    'Verwijdert lijn- en vulinstellingen die niets tekenen.',
  'export.optimize.plugin.cleanupEnableBackground': 'enable-background verwijderen',
  'export.optimize.plugin.cleanupEnableBackgroundHint':
    'Verwijdert het oude enable-background-attribuut als geen filter het nodig heeft.',
  'export.optimize.plugin.removeEmptyAttrs': 'Lege attributen verwijderen',
  'export.optimize.plugin.removeEmptyAttrsHint': 'Verwijdert attributen met een lege waarde.',
  'export.optimize.plugin.removeUnusedNS': 'Ongebruikte naamruimten verwijderen',
  'export.optimize.plugin.removeUnusedNSHint':
    'Verwijdert declaraties van naamruimten die nergens worden gebruikt.',
  'export.optimize.plugin.sortAttrs': 'Attributen sorteren',
  'export.optimize.plugin.sortAttrsHint':
    'Schrijft attributen in een vaste volgorde zodat het bestand bij compressie kleiner wordt.',
  'export.optimize.plugin.removeXlink': 'href gebruiken in plaats van xlink:href',
  'export.optimize.plugin.removeXlinkHint':
    'Schrijft links met href, dat door moderne browsers wordt ondersteund. Zeer oude viewers hebben xlink:href nodig.',
} satisfies Record<OptimizeKey, string>
