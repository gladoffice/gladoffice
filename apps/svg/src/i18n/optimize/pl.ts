// SPDX-License-Identifier: Apache-2.0
import type { OptimizeKey } from './en'

export default {
  'export.optimize.notice':
    'Mniejszy, zwykły plik SVG do użycia w sieci. Po ponownym otwarciu zabraknie osi czasu, kości i nazw warstw.',
  'export.optimize.precision': 'Precyzja',
  'export.optimize.precisionHint':
    'Ustala liczbę miejsc po przecinku we współrzędnych i wymiarach. Mniej miejsc zmniejsza plik, lecz zbyt mała precyzja może wyraźnie przesunąć punkty.',
  'export.optimize.transformPrecision': 'Precyzja przekształceń',
  'export.optimize.transformPrecisionHint':
    'Liczba miejsc po przecinku w przekształceniach i macierzach ścieżek.',
  'export.optimize.multipass': 'Wiele przebiegów',
  'export.optimize.multipassHint': 'Powtarza optymalizację, dopóki plik się zmniejsza.',
  'export.optimize.pretty': 'Formatuj kod',
  'export.optimize.prettyHint':
    'Dodaje wcięcia, aby ułatwić czytanie znaczników. Zwiększa rozmiar pliku.',
  'export.optimize.indent': 'Wcięcie',
  'export.optimize.advanced': 'Zaawansowane',
  'export.optimize.reset': 'Przywróć ustawienia domyślne',
  'export.optimize.info': 'Informacje o opcji „{option}”',
  'export.optimize.group.document': 'Dokument',
  'export.optimize.group.ids': 'Identyfikatory',
  'export.optimize.group.numbers': 'Liczby i ścieżki',
  'export.optimize.group.colours': 'Kolory',
  'export.optimize.group.styles': 'Style',
  'export.optimize.group.structure': 'Struktura',
  'export.optimize.group.attributes': 'Atrybuty',
  'export.optimize.plugin.removeDoctype': 'Usuń deklarację DOCTYPE',
  'export.optimize.plugin.removeDoctypeHint':
    'Usuwa wiersz <!DOCTYPE>, którego SVG nie potrzebuje.',
  'export.optimize.plugin.removeXMLProcInst': 'Usuń deklarację XML',
  'export.optimize.plugin.removeXMLProcInstHint': 'Usuwa wiersz <?xml …?> z początku pliku.',
  'export.optimize.plugin.removeComments': 'Usuń komentarze',
  'export.optimize.plugin.removeCommentsHint': 'Usuwa <!-- comments -->.',
  'export.optimize.plugin.removeMetadata': 'Usuń metadane',
  'export.optimize.plugin.removeMetadataHint':
    'Usuwa elementy <metadata> z danymi o autorstwie i licencji.',
  'export.optimize.plugin.removeEditorsNSData': 'Usuń dane edytorów',
  'export.optimize.plugin.removeEditorsNSDataHint':
    'Usuwa atrybuty i elementy dodane na własny użytek przez programy Inkscape, Illustrator i inne edytory.',
  'export.optimize.plugin.removeTitle': 'Usuń tytuł',
  'export.optimize.plugin.removeTitleHint':
    'Usuwa <title> używany przez czytniki ekranu i podpowiedzi. Zachowaj go, aby zapewnić dostępność grafiki.',
  'export.optimize.plugin.removeDesc': 'Usuń puste opisy',
  'export.optimize.plugin.removeDescHint':
    'Usuwa elementy <desc>, które są puste lub wskazują jedynie aplikację, w której utworzono plik.',
  'export.optimize.plugin.removeDimensions': 'Usuń szerokość i wysokość',
  'export.optimize.plugin.removeDimensionsHint':
    'Usuwa atrybuty szerokości i wysokości, zachowując viewBox. Obraz dopasowuje się wtedy do kontenera.',
  'export.optimize.plugin.removeViewBox': 'Usuń viewBox',
  'export.optimize.plugin.removeViewBoxHint':
    'Usuwa viewBox, gdy odpowiada szerokości i wysokości. Obraz przestaje się wtedy skalować.',
  'export.optimize.plugin.cleanupIds': 'Skróć identyfikatory',
  'export.optimize.plugin.cleanupIdsHint':
    'Skraca identyfikatory i usuwa nieużywane. Zachowuje te, z których może korzystać arkusz stylów lub skrypt.',
  'export.optimize.plugin.cleanupNumericValues': 'Zaokrąglij liczby',
  'export.optimize.plugin.cleanupNumericValuesHint':
    'Zaokrągla liczby zgodnie z ustawioną precyzją i usuwa domyślne jednostki, np. px.',
  'export.optimize.plugin.cleanupListOfValues': 'Zaokrąglij liczby na listach',
  'export.optimize.plugin.cleanupListOfValuesHint':
    'Zaokrągla też liczby na listach, np. współrzędne punktów, wartości viewBox oraz długości kresek i przerw obrysu.',
  'export.optimize.plugin.convertPathData': 'Skróć dane ścieżek',
  'export.optimize.plugin.convertPathDataHint':
    'Zapisuje dane ścieżek za pomocą krótszych poleceń i współrzędnych względnych, zaokrąglając liczby zgodnie z ustawioną precyzją.',
  'export.optimize.plugin.convertTransform': 'Skróć przekształcenia',
  'export.optimize.plugin.convertTransformHint': 'Scala i skraca listy przekształceń.',
  'export.optimize.plugin.convertShapeToPath': 'Zamień kształty na ścieżki',
  'export.optimize.plugin.convertShapeToPathHint':
    'Zamienia prostokąty, linie i wielokąty na ścieżki. Opcja domyślnie wyłączona, ponieważ animowane kształty przestałyby się poruszać.',
  'export.optimize.plugin.convertEllipseToCircle': 'Zamień elipsy na koła',
  'export.optimize.plugin.convertEllipseToCircleHint':
    'Zapisuje elipsę o równych promieniach jako koło.',
  'export.optimize.plugin.mergePaths': 'Scal ścieżki',
  'export.optimize.plugin.mergePathsHint': 'Łączy sąsiednie ścieżki o tym samym wyglądzie w jedną.',
  'export.optimize.plugin.convertColors': 'Skróć zapis kolorów',
  'export.optimize.plugin.convertColorsHint': 'Zapisuje kolory w najkrótszej postaci, np. #f00.',
  'export.optimize.plugin.convertOneStopGradients': 'Zamień gradienty jednopunktowe na kolory',
  'export.optimize.plugin.convertOneStopGradientsHint':
    'Zastępuje gradient z jednym punktem kolorem tego punktu.',
  'export.optimize.plugin.mergeStyles': 'Scal elementy <style>',
  'export.optimize.plugin.mergeStylesHint': 'Łączy kilka elementów <style> w jeden.',
  'export.optimize.plugin.inlineStyles': 'Przenieś style do elementów',
  'export.optimize.plugin.inlineStylesHint':
    'Reguły CSS pasujące do jednego elementu zapisuje w jego atrybucie style. Opcja domyślnie wyłączona, ponieważ może zmienić wygląd rysunku.',
  'export.optimize.plugin.minifyStyles': 'Minifikuj style',
  'export.optimize.plugin.minifyStylesHint':
    'Skraca CSS w elementach <style> i atrybutach style. Zachowuje animacje.',
  'export.optimize.plugin.convertStyleToAttrs': 'Zamień style na atrybuty',
  'export.optimize.plugin.convertStyleToAttrsHint':
    'Zapisuje właściwości z atrybutu style jako osobne atrybuty, jeśli zajmują mniej miejsca.',
  'export.optimize.plugin.collapseGroups': 'Spłaszcz grupy',
  'export.optimize.plugin.collapseGroupsHint':
    'Usuwa zbędne grupy. Opcja domyślnie wyłączona, ponieważ zakłóca animacje postaci oparte na kościach.',
  'export.optimize.plugin.moveElemsAttrsToGroup': 'Przenieś wspólne atrybuty do grup',
  'export.optimize.plugin.moveElemsAttrsToGroupHint':
    'Przenosi atrybuty wspólne dla wszystkich elementów podrzędnych na poziom grupy.',
  'export.optimize.plugin.moveGroupAttrsToElems': 'Przenieś przekształcenia na elementy grup',
  'export.optimize.plugin.moveGroupAttrsToElemsHint':
    'Przenosi przekształcenie grupy na należące do niej ścieżki.',
  'export.optimize.plugin.removeHiddenElems': 'Usuń ukryte elementy',
  'export.optimize.plugin.removeHiddenElemsHint':
    'Usuwa niewidoczne elementy. Opcja domyślnie wyłączona, ponieważ usuwa również kształty, które stopniowo stają się widoczne.',
  'export.optimize.plugin.removeEmptyContainers': 'Usuń puste grupy',
  'export.optimize.plugin.removeEmptyContainersHint': 'Usuwa puste grupy i inne puste kontenery.',
  'export.optimize.plugin.removeUselessDefs': 'Usuń nieużywane definicje',
  'export.optimize.plugin.removeUselessDefsHint':
    'Usuwa nieużywane gradienty, wzory i inne definicje.',
  'export.optimize.plugin.removeEmptyText': 'Usuń pusty tekst',
  'export.optimize.plugin.removeEmptyTextHint': 'Usuwa elementy tekstowe bez treści.',
  'export.optimize.plugin.sortDefsChildren': 'Sortuj definicje',
  'export.optimize.plugin.sortDefsChildrenHint':
    'Porządkuje definicje, aby plik lepiej się kompresował.',
  'export.optimize.plugin.cleanupAttrs': 'Uporządkuj odstępy w atrybutach',
  'export.optimize.plugin.cleanupAttrsHint':
    'Usuwa podziały wierszy i nadmiarowe spacje z wartości atrybutów.',
  'export.optimize.plugin.removeDeprecatedAttrs': 'Usuń przestarzałe atrybuty',
  'export.optimize.plugin.removeDeprecatedAttrsHint':
    'Usuwa atrybuty wycofane ze standardu SVG, jeśli nie wpływają na rysunek.',
  'export.optimize.plugin.removeUnknownsAndDefaults': 'Usuń nieznane i domyślne atrybuty',
  'export.optimize.plugin.removeUnknownsAndDefaultsHint':
    'Usuwa atrybuty nieznane w SVG oraz te, które mają wartość domyślną.',
  'export.optimize.plugin.removeNonInheritableGroupAttrs': 'Usuń zbędne atrybuty grup',
  'export.optimize.plugin.removeNonInheritableGroupAttrsHint':
    'Usuwa z grup atrybuty, których nie mogą dziedziczyć elementy podrzędne.',
  'export.optimize.plugin.removeUselessStrokeAndFill': 'Usuń zbędny obrys i wypełnienie',
  'export.optimize.plugin.removeUselessStrokeAndFillHint':
    'Usuwa ustawienia obrysu i wypełnienia, które niczego nie wyświetlają.',
  'export.optimize.plugin.cleanupEnableBackground': 'Usuń enable-background',
  'export.optimize.plugin.cleanupEnableBackgroundHint':
    'Usuwa stary atrybut enable-background tam, gdzie żaden filtr go nie potrzebuje.',
  'export.optimize.plugin.removeEmptyAttrs': 'Usuń puste atrybuty',
  'export.optimize.plugin.removeEmptyAttrsHint': 'Usuwa atrybuty o pustej wartości.',
  'export.optimize.plugin.removeUnusedNS': 'Usuń nieużywane przestrzenie nazw',
  'export.optimize.plugin.removeUnusedNSHint': 'Usuwa deklaracje nieużywanych przestrzeni nazw.',
  'export.optimize.plugin.sortAttrs': 'Sortuj atrybuty',
  'export.optimize.plugin.sortAttrsHint':
    'Zapisuje atrybuty w stałej kolejności, aby plik lepiej się kompresował.',
  'export.optimize.plugin.removeXlink': 'Użyj href zamiast xlink:href',
  'export.optimize.plugin.removeXlinkHint':
    'Zapisuje odsyłacze w atrybucie href, który obsługują obecne przeglądarki. Bardzo stare programy do wyświetlania SVG wymagają xlink:href.',
} satisfies Record<OptimizeKey, string>
