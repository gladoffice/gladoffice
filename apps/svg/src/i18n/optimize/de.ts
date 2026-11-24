// SPDX-License-Identifier: Apache-2.0
import type { OptimizeKey } from './en'

export default {
  'export.optimize.notice':
    'Ein kompaktes SVG fürs Web. Beim erneuten Öffnen fehlen Zeitleiste, Knochen und Ebenennamen.',
  'export.optimize.precision': 'Genauigkeit',
  'export.optimize.precisionHint':
    'Bestimmt die Nachkommastellen für Koordinaten und Größen. Weniger Stellen sparen Platz, bei zu wenigen verschieben sich Punkte sichtbar.',
  'export.optimize.transformPrecision': 'Genauigkeit von Transformationen',
  'export.optimize.transformPrecisionHint':
    'Nachkommastellen für Transformationen und Pfadmatrizen.',
  'export.optimize.multipass': 'Mehrere Durchläufe',
  'export.optimize.multipassHint':
    'Wiederholt die Optimierung, bis die Datei nicht mehr kleiner wird.',
  'export.optimize.pretty': 'Lesbar formatieren',
  'export.optimize.prettyHint':
    'Rückt das Markup ein, damit es leichter zu lesen ist. Die Datei wird dadurch größer.',
  'export.optimize.indent': 'Einrückung',
  'export.optimize.advanced': 'Erweitert',
  'export.optimize.reset': 'Auf Standardwerte zurücksetzen',
  'export.optimize.info': 'Infos zu {option}',
  'export.optimize.group.document': 'Dokument',
  'export.optimize.group.ids': 'IDs',
  'export.optimize.group.numbers': 'Zahlen und Pfade',
  'export.optimize.group.colours': 'Farben',
  'export.optimize.group.styles': 'Stile',
  'export.optimize.group.structure': 'Struktur',
  'export.optimize.group.attributes': 'Attribute',
  'export.optimize.plugin.removeDoctype': 'Dokumenttypdeklaration entfernen',
  'export.optimize.plugin.removeDoctypeHint':
    'Entfernt die Zeile <!DOCTYPE>, die SVG nicht benötigt.',
  'export.optimize.plugin.removeXMLProcInst': 'XML-Deklaration entfernen',
  'export.optimize.plugin.removeXMLProcInstHint': 'Entfernt die Zeile <?xml …?> am Dateianfang.',
  'export.optimize.plugin.removeComments': 'Kommentare entfernen',
  'export.optimize.plugin.removeCommentsHint': 'Entfernt <!-- comments -->.',
  'export.optimize.plugin.removeMetadata': 'Metadaten entfernen',
  'export.optimize.plugin.removeMetadataHint':
    'Entfernt <metadata>-Elemente mit Angaben zu Urheberschaft und Lizenz.',
  'export.optimize.plugin.removeEditorsNSData': 'Editordaten entfernen',
  'export.optimize.plugin.removeEditorsNSDataHint':
    'Entfernt Attribute und Elemente, die Inkscape, Illustrator und andere Editoren für den eigenen Gebrauch hinzufügen.',
  'export.optimize.plugin.removeTitle': 'Titel entfernen',
  'export.optimize.plugin.removeTitleHint':
    'Entfernt das <title>-Element, das Screenreader und Kurzinfos nutzen. Behalten Sie es für barrierefreie Grafiken bei.',
  'export.optimize.plugin.removeDesc': 'Leere Beschreibungen entfernen',
  'export.optimize.plugin.removeDescHint':
    'Entfernt <desc>-Elemente, die leer sind oder nur die App nennen, mit der die Datei erstellt wurde.',
  'export.optimize.plugin.removeDimensions': 'Breite und Höhe entfernen',
  'export.optimize.plugin.removeDimensionsHint':
    'Entfernt Breite und Höhe, damit sich das Bild an seinen Container anpasst. Die viewBox bleibt erhalten.',
  'export.optimize.plugin.removeViewBox': 'viewBox entfernen',
  'export.optimize.plugin.removeViewBoxHint':
    'Entfernt die viewBox, wenn sie der Breite und Höhe entspricht. Das Bild skaliert dann nicht mehr.',
  'export.optimize.plugin.cleanupIds': 'IDs kürzen',
  'export.optimize.plugin.cleanupIdsHint':
    'Kürzt IDs und entfernt ungenutzte IDs. IDs, die ein Stylesheet oder Skript verwenden könnte, bleiben erhalten.',
  'export.optimize.plugin.cleanupNumericValues': 'Zahlen runden',
  'export.optimize.plugin.cleanupNumericValuesHint':
    'Rundet Zahlen auf die eingestellte Genauigkeit und entfernt Standardeinheiten wie px.',
  'export.optimize.plugin.cleanupListOfValues': 'Zahlenlisten runden',
  'export.optimize.plugin.cleanupListOfValuesHint':
    'Rundet auch Zahlen in Listen, etwa für Punkte, viewBox und Strichelung.',
  'export.optimize.plugin.convertPathData': 'Pfaddaten kürzen',
  'export.optimize.plugin.convertPathDataHint':
    'Verwendet relative und kürzere Befehle für Pfaddaten und rundet auf die eingestellte Genauigkeit.',
  'export.optimize.plugin.convertTransform': 'Transformationen kürzen',
  'export.optimize.plugin.convertTransformHint':
    'Führt Listen von Transformationen zusammen und kürzt sie.',
  'export.optimize.plugin.convertShapeToPath': 'Formen in Pfade umwandeln',
  'export.optimize.plugin.convertShapeToPathHint':
    'Wandelt Rechtecke, Linien und Polygone in Pfade um. Standardmäßig deaktiviert, da animierte Formen dabei ihre Bewegung verlieren.',
  'export.optimize.plugin.convertEllipseToCircle': 'Ellipsen in Kreise umwandeln',
  'export.optimize.plugin.convertEllipseToCircleHint':
    'Schreibt eine Ellipse mit gleichen Radien als Kreis.',
  'export.optimize.plugin.mergePaths': 'Pfade zusammenführen',
  'export.optimize.plugin.mergePathsHint':
    'Fasst benachbarte Pfade mit gleichem Aussehen zu einem Pfad zusammen.',
  'export.optimize.plugin.convertColors': 'Farbangaben kürzen',
  'export.optimize.plugin.convertColorsHint':
    'Schreibt Farbangaben in ihrer kürzesten Form, zum Beispiel #f00.',
  'export.optimize.plugin.convertOneStopGradients':
    'Verläufe mit einem Farbstopp durch Farben ersetzen',
  'export.optimize.plugin.convertOneStopGradientsHint':
    'Ersetzt einen Verlauf mit nur einem Farbstopp durch dessen Farbe.',
  'export.optimize.plugin.mergeStyles': 'Stilelemente zusammenführen',
  'export.optimize.plugin.mergeStylesHint':
    'Fasst mehrere <style>-Elemente zu einem Element zusammen.',
  'export.optimize.plugin.inlineStyles': 'Stile in Elemente verschieben',
  'export.optimize.plugin.inlineStylesHint':
    'Verschiebt CSS-Regeln, die nur auf ein Element zutreffen, in dessen style-Attribut. Standardmäßig deaktiviert, da sich das Aussehen der Zeichnung ändern kann.',
  'export.optimize.plugin.minifyStyles': 'Stile minimieren',
  'export.optimize.plugin.minifyStylesHint':
    'Kürzt CSS in <style>-Elementen und style-Attributen. Animationen bleiben erhalten.',
  'export.optimize.plugin.convertStyleToAttrs': 'Stile in Attribute umwandeln',
  'export.optimize.plugin.convertStyleToAttrsHint':
    'Schreibt Stileigenschaften als Attribute, wenn die Schreibweise dadurch kürzer wird.',
  'export.optimize.plugin.collapseGroups': 'Gruppen vereinfachen',
  'export.optimize.plugin.collapseGroupsHint':
    'Entfernt Gruppen ohne eigene Wirkung. Standardmäßig deaktiviert, da sonst die Animation von Figuren mit Knochen nicht mehr funktioniert.',
  'export.optimize.plugin.moveElemsAttrsToGroup': 'Gemeinsame Attribute in Gruppen verschieben',
  'export.optimize.plugin.moveElemsAttrsToGroupHint':
    'Verschiebt Attribute, die alle Kindelemente gemeinsam haben, in deren Gruppe.',
  'export.optimize.plugin.moveGroupAttrsToElems':
    'Gruppentransformationen auf Kindelemente verschieben',
  'export.optimize.plugin.moveGroupAttrsToElemsHint':
    'Verschiebt die Transformation einer Gruppe auf ihre Pfade.',
  'export.optimize.plugin.removeHiddenElems': 'Ausgeblendete Elemente entfernen',
  'export.optimize.plugin.removeHiddenElemsHint':
    'Entfernt unsichtbare Elemente. Standardmäßig deaktiviert, da auch Formen entfernt werden, die erst im Laufe der Animation eingeblendet werden.',
  'export.optimize.plugin.removeEmptyContainers': 'Leere Gruppen entfernen',
  'export.optimize.plugin.removeEmptyContainersHint':
    'Entfernt leere Gruppen und andere leere Container.',
  'export.optimize.plugin.removeUselessDefs': 'Ungenutzte Definitionen entfernen',
  'export.optimize.plugin.removeUselessDefsHint':
    'Entfernt Verläufe, Muster und andere ungenutzte Definitionen.',
  'export.optimize.plugin.removeEmptyText': 'Leere Texte entfernen',
  'export.optimize.plugin.removeEmptyTextHint': 'Entfernt Textelemente ohne Text.',
  'export.optimize.plugin.sortDefsChildren': 'Definitionen sortieren',
  'export.optimize.plugin.sortDefsChildrenHint':
    'Sortiert die Definitionen, damit sich die Datei besser komprimieren lässt.',
  'export.optimize.plugin.cleanupAttrs': 'Leerraum in Attributen bereinigen',
  'export.optimize.plugin.cleanupAttrsHint':
    'Entfernt Zeilenumbrüche und überflüssige Leerzeichen in Attributwerten.',
  'export.optimize.plugin.removeDeprecatedAttrs': 'Veraltete Attribute entfernen',
  'export.optimize.plugin.removeDeprecatedAttrsHint':
    'Entfernt Attribute, die SVG nicht mehr definiert und die keine Wirkung haben.',
  'export.optimize.plugin.removeUnknownsAndDefaults':
    'Unbekannte Attribute und Standardwerte entfernen',
  'export.optimize.plugin.removeUnknownsAndDefaultsHint':
    'Entfernt Attribute, die SVG nicht kennt oder die auf ihren Standardwert gesetzt sind.',
  'export.optimize.plugin.removeNonInheritableGroupAttrs':
    'Überflüssige Gruppenattribute entfernen',
  'export.optimize.plugin.removeNonInheritableGroupAttrsHint':
    'Entfernt Gruppenattribute, die Kindelemente nicht erben können.',
  'export.optimize.plugin.removeUselessStrokeAndFill':
    'Wirkungslose Konturen und Flächen entfernen',
  'export.optimize.plugin.removeUselessStrokeAndFillHint':
    'Entfernt Einstellungen für Kontur und Fläche, die nichts zeichnen.',
  'export.optimize.plugin.cleanupEnableBackground': 'enable-background entfernen',
  'export.optimize.plugin.cleanupEnableBackgroundHint':
    'Entfernt das veraltete Attribut enable-background, wenn kein Filter es benötigt.',
  'export.optimize.plugin.removeEmptyAttrs': 'Leere Attribute entfernen',
  'export.optimize.plugin.removeEmptyAttrsHint': 'Entfernt Attribute mit leerem Wert.',
  'export.optimize.plugin.removeUnusedNS': 'Ungenutzte Namensräume entfernen',
  'export.optimize.plugin.removeUnusedNSHint': 'Entfernt ungenutzte Namensraumdeklarationen.',
  'export.optimize.plugin.sortAttrs': 'Attribute sortieren',
  'export.optimize.plugin.sortAttrsHint':
    'Schreibt Attribute in einer festen Reihenfolge, damit sich die Datei besser komprimieren lässt.',
  'export.optimize.plugin.removeXlink': 'xlink:href durch href ersetzen',
  'export.optimize.plugin.removeXlinkHint':
    'Schreibt Links mit href, das aktuelle Browser lesen können. Sehr alte Bildbetrachter benötigen xlink:href.',
} satisfies Record<OptimizeKey, string>
