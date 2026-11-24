// SPDX-License-Identifier: Apache-2.0
import type { OptimizeKey } from './en'

export default {
  'export.optimize.notice':
    'Menší soubor SVG pro web. Při opětovném otevření se ztratí časová osa, kosti a názvy vrstev.',
  'export.optimize.precision': 'Přesnost',
  'export.optimize.precisionHint':
    'Určuje počet desetinných míst u souřadnic a rozměrů. Méně míst zmenší soubor a při příliš nízké přesnosti se body viditelně posunou.',
  'export.optimize.transformPrecision': 'Přesnost transformací',
  'export.optimize.transformPrecisionHint':
    'Počet desetinných míst v transformacích a maticích cest.',
  'export.optimize.multipass': 'Více průchodů',
  'export.optimize.multipassHint': 'Opakuje optimalizaci, dokud se soubor zmenšuje.',
  'export.optimize.pretty': 'Formátovat kód',
  'export.optimize.prettyHint': 'Odsadí kód pro snazší čtení. Soubor bude větší.',
  'export.optimize.indent': 'Odsazení',
  'export.optimize.advanced': 'Pokročilé',
  'export.optimize.reset': 'Obnovit výchozí nastavení',
  'export.optimize.info': 'O možnosti „{option}“',
  'export.optimize.group.document': 'Dokument',
  'export.optimize.group.ids': 'Identifikátory',
  'export.optimize.group.numbers': 'Čísla a cesty',
  'export.optimize.group.colours': 'Barvy',
  'export.optimize.group.styles': 'Styly',
  'export.optimize.group.structure': 'Struktura',
  'export.optimize.group.attributes': 'Atributy',
  'export.optimize.plugin.removeDoctype': 'Odstranit DOCTYPE',
  'export.optimize.plugin.removeDoctypeHint': 'Odstraní řádek <!DOCTYPE>, který SVG nepotřebuje.',
  'export.optimize.plugin.removeXMLProcInst': 'Odstranit deklaraci XML',
  'export.optimize.plugin.removeXMLProcInstHint': 'Odstraní úvodní řádek <?xml …?>.',
  'export.optimize.plugin.removeComments': 'Odstranit komentáře',
  'export.optimize.plugin.removeCommentsHint': 'Odstraní <!-- comments -->.',
  'export.optimize.plugin.removeMetadata': 'Odstranit metadata',
  'export.optimize.plugin.removeMetadataHint':
    'Odstraní prvky <metadata> s údaji o autorství a licenci.',
  'export.optimize.plugin.removeEditorsNSData': 'Odstranit data editorů',
  'export.optimize.plugin.removeEditorsNSDataHint':
    'Odstraní atributy a prvky, které Inkscape, Illustrator a další editory přidávají pro vlastní potřebu.',
  'export.optimize.plugin.removeTitle': 'Odstranit název',
  'export.optimize.plugin.removeTitleHint':
    'Odstraní prvek <title>, který používají čtečky obrazovky a popisky při najetí myší. Pro přístupnou grafiku ho ponechte.',
  'export.optimize.plugin.removeDesc': 'Odstranit prázdné popisy',
  'export.optimize.plugin.removeDescHint':
    'Odstraní prvky <desc>, které jsou prázdné nebo uvádějí jen aplikaci, v níž soubor vznikl.',
  'export.optimize.plugin.removeDimensions': 'Odstranit šířku a výšku',
  'export.optimize.plugin.removeDimensionsHint':
    'Ponechá viewBox a odstraní šířku a výšku, aby se obrázek přizpůsobil velikosti kontejneru.',
  'export.optimize.plugin.removeViewBox': 'Odstranit viewBox',
  'export.optimize.plugin.removeViewBoxHint':
    'Odstraní viewBox, pokud odpovídá šířce a výšce. Obrázek se pak už nebude přizpůsobovat velikosti kontejneru.',
  'export.optimize.plugin.cleanupIds': 'Zkrátit identifikátory',
  'export.optimize.plugin.cleanupIdsHint':
    'Zkrátí identifikátory a odstraní nepoužívané. Ponechá ty, které může používat šablona stylů nebo skript.',
  'export.optimize.plugin.cleanupNumericValues': 'Zaokrouhlit čísla',
  'export.optimize.plugin.cleanupNumericValuesHint':
    'Zaokrouhlí čísla podle nastavené přesnosti a odstraní výchozí jednotky, například px.',
  'export.optimize.plugin.cleanupListOfValues': 'Zaokrouhlit seznamy čísel',
  'export.optimize.plugin.cleanupListOfValuesHint':
    'Zaokrouhlí také čísla v seznamech, například souřadnice bodů, hodnoty viewBox a délky čárkování.',
  'export.optimize.plugin.convertPathData': 'Zkrátit data cest',
  'export.optimize.plugin.convertPathDataHint':
    'Použije relativní a kratší příkazy pro zápis cest a zaokrouhlí čísla podle nastavené přesnosti.',
  'export.optimize.plugin.convertTransform': 'Zkrátit transformace',
  'export.optimize.plugin.convertTransformHint': 'Sloučí a zkrátí seznamy transformací.',
  'export.optimize.plugin.convertShapeToPath': 'Převést tvary na cesty',
  'export.optimize.plugin.convertShapeToPathHint':
    'Převede obdélníky, čáry a mnohoúhelníky na cesty. Ve výchozím nastavení vypnuto, protože by se animované tvary přestaly pohybovat.',
  'export.optimize.plugin.convertEllipseToCircle': 'Převést elipsy na kružnice',
  'export.optimize.plugin.convertEllipseToCircleHint':
    'Zapíše elipsu se shodnými poloměry jako kružnici.',
  'export.optimize.plugin.mergePaths': 'Sloučit cesty',
  'export.optimize.plugin.mergePathsHint': 'Spojí sousední cesty se stejným vzhledem do jedné.',
  'export.optimize.plugin.convertColors': 'Zkrátit zápis barev',
  'export.optimize.plugin.convertColorsHint':
    'Zapíše barvy v nejkratším možném zápisu, například #f00.',
  'export.optimize.plugin.convertOneStopGradients': 'Přechody s jednou zarážkou na barvy',
  'export.optimize.plugin.convertOneStopGradientsHint':
    'Přechod s jedinou zarážkou nahradí její barvou.',
  'export.optimize.plugin.mergeStyles': 'Sloučit prvky se styly',
  'export.optimize.plugin.mergeStylesHint': 'Sloučí několik prvků <style> do jednoho.',
  'export.optimize.plugin.inlineStyles': 'Přesunout styly do prvků',
  'export.optimize.plugin.inlineStylesHint':
    'Pravidla CSS, která platí pro jediný prvek, přesune do jeho atributu style. Ve výchozím nastavení vypnuto, protože se vzhled kresby může změnit.',
  'export.optimize.plugin.minifyStyles': 'Minifikovat styly',
  'export.optimize.plugin.minifyStylesHint':
    'Zkrátí CSS v prvcích <style> a atributech style. Animace zůstanou zachovány.',
  'export.optimize.plugin.convertStyleToAttrs': 'Převést styly na atributy',
  'export.optimize.plugin.convertStyleToAttrsHint':
    'Zapíše vlastnosti stylů jako atributy, pokud je zápis kratší.',
  'export.optimize.plugin.collapseGroups': 'Zjednodušit skupiny',
  'export.optimize.plugin.collapseGroupsHint':
    'Odstraní nadbytečné skupiny. Ve výchozím nastavení vypnuto, protože se tím naruší animace postav s kostmi.',
  'export.optimize.plugin.moveElemsAttrsToGroup': 'Přesunout společné atributy do skupin',
  'export.optimize.plugin.moveElemsAttrsToGroupHint':
    'Přesune atributy společné všem podřízeným prvkům do jejich skupiny.',
  'export.optimize.plugin.moveGroupAttrsToElems': 'Přenést transformace skupin na potomky',
  'export.optimize.plugin.moveGroupAttrsToElemsHint': 'Přesune transformaci skupiny na její cesty.',
  'export.optimize.plugin.removeHiddenElems': 'Odstranit skryté prvky',
  'export.optimize.plugin.removeHiddenElemsHint':
    'Odstraní neviditelné prvky. Ve výchozím nastavení vypnuto, protože by odstranilo i tvary, které se mají v animaci postupně objevit.',
  'export.optimize.plugin.removeEmptyContainers': 'Odstranit prázdné skupiny',
  'export.optimize.plugin.removeEmptyContainersHint':
    'Odstraní prázdné skupiny a další prázdné kontejnery.',
  'export.optimize.plugin.removeUselessDefs': 'Odstranit nepoužívané definice',
  'export.optimize.plugin.removeUselessDefsHint':
    'Odstraní přechody, vzory a další nepoužívané definice.',
  'export.optimize.plugin.removeEmptyText': 'Odstranit prázdný text',
  'export.optimize.plugin.removeEmptyTextHint': 'Odstraní textové prvky bez textu.',
  'export.optimize.plugin.sortDefsChildren': 'Seřadit definice',
  'export.optimize.plugin.sortDefsChildrenHint': 'Seřadí definice, aby se soubor lépe komprimoval.',
  'export.optimize.plugin.cleanupAttrs': 'Upravit mezery v atributech',
  'export.optimize.plugin.cleanupAttrsHint':
    'Odstraní zalomení řádků a nadbytečné mezery v hodnotách atributů.',
  'export.optimize.plugin.removeDeprecatedAttrs': 'Odstranit zastaralé atributy',
  'export.optimize.plugin.removeDeprecatedAttrsHint':
    'Odstraní atributy, které SVG už nedefinuje a které nemají žádný účinek.',
  'export.optimize.plugin.removeUnknownsAndDefaults': 'Odstranit neznámé a výchozí atributy',
  'export.optimize.plugin.removeUnknownsAndDefaultsHint':
    'Odstraní atributy, které SVG nezná nebo které mají výchozí hodnotu.',
  'export.optimize.plugin.removeNonInheritableGroupAttrs': 'Odstranit zbytečné atributy skupin',
  'export.optimize.plugin.removeNonInheritableGroupAttrsHint':
    'Odstraní atributy skupin, které podřízené prvky nemohou zdědit.',
  'export.optimize.plugin.removeUselessStrokeAndFill': 'Odstranit zbytečné obrysy a výplně',
  'export.optimize.plugin.removeUselessStrokeAndFillHint':
    'Odstraní nastavení obrysů a výplní, která nic nevykreslují.',
  'export.optimize.plugin.cleanupEnableBackground': 'Odstranit enable-background',
  'export.optimize.plugin.cleanupEnableBackgroundHint':
    'Odstraní zastaralý atribut enable-background tam, kde ho nepotřebuje žádný filtr.',
  'export.optimize.plugin.removeEmptyAttrs': 'Odstranit prázdné atributy',
  'export.optimize.plugin.removeEmptyAttrsHint': 'Odstraní atributy s prázdnou hodnotou.',
  'export.optimize.plugin.removeUnusedNS': 'Odstranit nepoužívané jmenné prostory',
  'export.optimize.plugin.removeUnusedNSHint':
    'Odstraní deklarace nepoužívaných jmenných prostorů.',
  'export.optimize.plugin.sortAttrs': 'Seřadit atributy',
  'export.optimize.plugin.sortAttrsHint':
    'Zapíše atributy v pevném pořadí, aby se soubor lépe komprimoval.',
  'export.optimize.plugin.removeXlink': 'Použít href místo xlink:href',
  'export.optimize.plugin.removeXlinkHint':
    'Zapíše odkazy pomocí href, který současné prohlížeče podporují. Velmi staré prohlížeče SVG potřebují xlink:href.',
} satisfies Record<OptimizeKey, string>
