// SPDX-License-Identifier: Apache-2.0
import type { OptimizeKey } from './en'

export default {
  'export.optimize.notice':
    'Un SVG standard allégé pour le web. La chronologie, les os et les noms de calques seront perdus à la réouverture.',
  'export.optimize.precision': 'Précision',
  'export.optimize.precisionHint':
    'Nombre de décimales conservées dans les coordonnées et les dimensions. Une valeur plus basse allège le fichier, mais une valeur trop faible déplace les points de façon visible.',
  'export.optimize.transformPrecision': 'Précision des transformations',
  'export.optimize.transformPrecisionHint':
    'Décimales conservées dans les transformations et les matrices des tracés.',
  'export.optimize.multipass': 'Passes multiples',
  'export.optimize.multipassHint': 'Relance l’optimisation tant que la taille du fichier diminue.',
  'export.optimize.pretty': 'Mise en forme lisible',
  'export.optimize.prettyHint':
    'Indente le balisage pour faciliter sa lecture, ce qui augmente la taille du fichier.',
  'export.optimize.indent': 'Indentation',
  'export.optimize.advanced': 'Options avancées',
  'export.optimize.reset': 'Rétablir les valeurs par défaut',
  'export.optimize.info': 'Aide sur « {option} »',
  'export.optimize.group.document': 'Document',
  'export.optimize.group.ids': 'Identifiants',
  'export.optimize.group.numbers': 'Nombres et tracés',
  'export.optimize.group.colours': 'Couleurs',
  'export.optimize.group.styles': 'Styles',
  'export.optimize.group.structure': 'Structure',
  'export.optimize.group.attributes': 'Attributs',
  'export.optimize.plugin.removeDoctype': 'Supprimer la déclaration de type',
  'export.optimize.plugin.removeDoctypeHint':
    'Supprime la ligne <!DOCTYPE>, inutile dans un fichier SVG.',
  'export.optimize.plugin.removeXMLProcInst': 'Supprimer la déclaration XML',
  'export.optimize.plugin.removeXMLProcInstHint':
    'Supprime la ligne <?xml …?> au début du fichier.',
  'export.optimize.plugin.removeComments': 'Supprimer les commentaires',
  'export.optimize.plugin.removeCommentsHint': 'Supprime les commentaires <!-- comments -->.',
  'export.optimize.plugin.removeMetadata': 'Supprimer les métadonnées',
  'export.optimize.plugin.removeMetadataHint':
    'Supprime les éléments <metadata> (informations de création et de licence).',
  'export.optimize.plugin.removeEditorsNSData': 'Supprimer les données des éditeurs',
  'export.optimize.plugin.removeEditorsNSDataHint':
    'Supprime les attributs et éléments qu’Inkscape, Illustrator et les autres éditeurs ajoutent pour leur propre usage.',
  'export.optimize.plugin.removeTitle': 'Supprimer le titre',
  'export.optimize.plugin.removeTitleHint':
    'Supprime <title>. Conservez cet élément pour les lecteurs d’écran et les infobulles.',
  'export.optimize.plugin.removeDesc': 'Supprimer les descriptions vides',
  'export.optimize.plugin.removeDescHint':
    'Supprime les éléments <desc> vides ou qui indiquent seulement quelle application a créé le fichier.',
  'export.optimize.plugin.removeDimensions': 'Supprimer la largeur et la hauteur',
  'export.optimize.plugin.removeDimensionsHint':
    'Supprime la largeur et la hauteur. L’image s’adapte à son conteneur grâce au viewBox conservé.',
  'export.optimize.plugin.removeViewBox': 'Supprimer le viewBox',
  'export.optimize.plugin.removeViewBoxHint':
    'Supprime le viewBox lorsqu’il correspond à la largeur et à la hauteur. L’image ne s’adapte alors plus à son conteneur.',
  'export.optimize.plugin.cleanupIds': 'Raccourcir les identifiants',
  'export.optimize.plugin.cleanupIdsHint':
    'Raccourcit les identifiants et supprime ceux qui ne sont pas utilisés. Conserve ceux qu’une feuille de style ou un script pourrait utiliser.',
  'export.optimize.plugin.cleanupNumericValues': 'Arrondir les nombres',
  'export.optimize.plugin.cleanupNumericValuesHint':
    'Arrondit les nombres selon la précision choisie et retire les unités par défaut comme px.',
  'export.optimize.plugin.cleanupListOfValues': 'Arrondir les listes de nombres',
  'export.optimize.plugin.cleanupListOfValuesHint':
    'Arrondit aussi les nombres dans les listes (points, viewBox, longueurs de tirets).',
  'export.optimize.plugin.convertPathData': 'Raccourcir les données de tracé',
  'export.optimize.plugin.convertPathDataHint':
    'Écrit les données de tracé avec des commandes relatives et plus courtes, en arrondissant les valeurs selon la précision choisie.',
  'export.optimize.plugin.convertTransform': 'Raccourcir les transformations',
  'export.optimize.plugin.convertTransformHint':
    'Fusionne et raccourcit les listes de transformations.',
  'export.optimize.plugin.convertShapeToPath': 'Convertir les formes en tracés',
  'export.optimize.plugin.convertShapeToPathHint':
    'Convertit les rectangles, les lignes et les polygones en tracés. Cette option est désactivée par défaut, car les formes animées cesseraient de bouger.',
  'export.optimize.plugin.convertEllipseToCircle': 'Convertir les ellipses en cercles',
  'export.optimize.plugin.convertEllipseToCircleHint':
    'Convertit en cercle une ellipse dont les deux rayons sont égaux.',
  'export.optimize.plugin.mergePaths': 'Fusionner les tracés',
  'export.optimize.plugin.mergePathsHint': 'Fusionne les tracés voisins qui ont la même apparence.',
  'export.optimize.plugin.convertColors': 'Raccourcir les codes couleur',
  'export.optimize.plugin.convertColorsHint':
    'Écrit les couleurs sous leur forme la plus courte, comme #f00.',
  'export.optimize.plugin.convertOneStopGradients': 'Convertir en couleur les dégradés à un point',
  'export.optimize.plugin.convertOneStopGradientsHint':
    'Remplace un dégradé à un seul point par la couleur de ce point.',
  'export.optimize.plugin.mergeStyles': 'Fusionner les éléments de style',
  'export.optimize.plugin.mergeStylesHint': 'Fusionne plusieurs éléments <style> en un seul.',
  'export.optimize.plugin.inlineStyles': 'Déplacer les styles dans les éléments',
  'export.optimize.plugin.inlineStylesHint':
    'Déplace les règles CSS qui s’appliquent à un seul élément dans son attribut de style. Cette option est désactivée par défaut, car elle peut modifier l’apparence du dessin.',
  'export.optimize.plugin.minifyStyles': 'Minifier les styles',
  'export.optimize.plugin.minifyStylesHint':
    'Raccourcit le CSS dans les éléments <style> et les attributs de style. Les animations sont conservées.',
  'export.optimize.plugin.convertStyleToAttrs': 'Convertir les styles en attributs',
  'export.optimize.plugin.convertStyleToAttrsHint':
    'Écrit les propriétés de style sous forme d’attributs lorsque cela prend moins de place.',
  'export.optimize.plugin.collapseGroups': 'Supprimer les groupes redondants',
  'export.optimize.plugin.collapseGroupsHint':
    'Supprime les groupes superflus. Cette option est désactivée par défaut, car elle perturbe les animations de personnages qui utilisent des os.',
  'export.optimize.plugin.moveElemsAttrsToGroup': 'Déplacer les attributs communs vers les groupes',
  'export.optimize.plugin.moveElemsAttrsToGroupHint':
    'Déplace vers le groupe les attributs communs à tous ses enfants.',
  'export.optimize.plugin.moveGroupAttrsToElems': 'Déplacer les transformations vers les enfants',
  'export.optimize.plugin.moveGroupAttrsToElemsHint':
    'Déplace la transformation d’un groupe vers les tracés qu’il contient.',
  'export.optimize.plugin.removeHiddenElems': 'Supprimer les éléments masqués',
  'export.optimize.plugin.removeHiddenElemsHint':
    'Supprime les éléments invisibles. Cette option est désactivée par défaut, car elle supprime aussi les formes qui apparaissent en fondu.',
  'export.optimize.plugin.removeEmptyContainers': 'Supprimer les groupes vides',
  'export.optimize.plugin.removeEmptyContainersHint':
    'Supprime les groupes et autres conteneurs vides.',
  'export.optimize.plugin.removeUselessDefs': 'Supprimer les définitions inutilisées',
  'export.optimize.plugin.removeUselessDefsHint':
    'Supprime les définitions inutilisées, comme les dégradés ou les motifs.',
  'export.optimize.plugin.removeEmptyText': 'Supprimer les textes vides',
  'export.optimize.plugin.removeEmptyTextHint': 'Supprime les éléments de texte sans contenu.',
  'export.optimize.plugin.sortDefsChildren': 'Trier les définitions',
  'export.optimize.plugin.sortDefsChildrenHint':
    'Trie les définitions pour améliorer la compression du fichier.',
  'export.optimize.plugin.cleanupAttrs': 'Nettoyer les espaces dans les attributs',
  'export.optimize.plugin.cleanupAttrsHint':
    'Supprime les sauts de ligne et les espaces superflus dans les valeurs des attributs.',
  'export.optimize.plugin.removeDeprecatedAttrs': 'Supprimer les attributs obsolètes',
  'export.optimize.plugin.removeDeprecatedAttrsHint':
    'Supprime les attributs que SVG ne définit plus lorsqu’ils n’ont aucun effet.',
  'export.optimize.plugin.removeUnknownsAndDefaults':
    'Supprimer les attributs inconnus ou par défaut',
  'export.optimize.plugin.removeUnknownsAndDefaultsHint':
    'Supprime les attributs inconnus de SVG et ceux qui ont leur valeur par défaut.',
  'export.optimize.plugin.removeNonInheritableGroupAttrs':
    'Supprimer les attributs de groupe inutiles',
  'export.optimize.plugin.removeNonInheritableGroupAttrsHint':
    'Supprime les attributs de groupe dont les éléments enfants ne peuvent pas hériter.',
  'export.optimize.plugin.removeUselessStrokeAndFill':
    'Supprimer les contours et remplissages inutiles',
  'export.optimize.plugin.removeUselessStrokeAndFillHint':
    'Supprime les réglages de contour et de remplissage sans effet visible.',
  'export.optimize.plugin.cleanupEnableBackground': 'Supprimer enable-background',
  'export.optimize.plugin.cleanupEnableBackgroundHint':
    'Supprime l’ancien attribut enable-background lorsqu’aucun filtre n’en a besoin.',
  'export.optimize.plugin.removeEmptyAttrs': 'Supprimer les attributs vides',
  'export.optimize.plugin.removeEmptyAttrsHint': 'Supprime les attributs dont la valeur est vide.',
  'export.optimize.plugin.removeUnusedNS': 'Supprimer les espaces de noms inutilisés',
  'export.optimize.plugin.removeUnusedNSHint':
    'Supprime les déclarations d’espaces de noms inutilisées.',
  'export.optimize.plugin.sortAttrs': 'Trier les attributs',
  'export.optimize.plugin.sortAttrsHint':
    'Écrit les attributs dans un ordre fixe pour améliorer la compression du fichier.',
  'export.optimize.plugin.removeXlink': 'Utiliser href à la place de xlink:href',
  'export.optimize.plugin.removeXlinkHint':
    'Écrit les liens avec href, reconnu par les navigateurs actuels. Les visionneuses très anciennes nécessitent xlink:href.',
} satisfies Record<OptimizeKey, string>
