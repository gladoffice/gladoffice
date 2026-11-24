// SPDX-License-Identifier: Apache-2.0
import type { OptimizeKey } from './en'

export default {
  'export.optimize.notice':
    'Un SVG semplice e più leggero per il web. Se lo riapri, perdi la timeline, le ossa e i nomi dei livelli.',
  'export.optimize.precision': 'Precisione',
  'export.optimize.precisionHint':
    'Cifre decimali da conservare nelle coordinate e nelle dimensioni. Meno cifre alleggeriscono il file, ma se sono troppo poche i punti si spostano visibilmente.',
  'export.optimize.transformPrecision': 'Precisione delle trasformazioni',
  'export.optimize.transformPrecisionHint':
    'Cifre decimali da conservare nelle trasformazioni e nelle matrici dei tracciati.',
  'export.optimize.multipass': 'Passaggi multipli',
  'export.optimize.multipassHint':
    'Ripete l’ottimizzazione finché le dimensioni del file smettono di diminuire.',
  'export.optimize.pretty': 'Formatta il markup',
  'export.optimize.prettyHint':
    'Aggiunge rientri per rendere il markup più leggibile. Il file diventa più grande.',
  'export.optimize.indent': 'Rientro',
  'export.optimize.advanced': 'Opzioni avanzate',
  'export.optimize.reset': 'Ripristina impostazioni predefinite',
  'export.optimize.info': 'Informazioni su “{option}”',
  'export.optimize.group.document': 'Documento',
  'export.optimize.group.ids': 'ID',
  'export.optimize.group.numbers': 'Numeri e tracciati',
  'export.optimize.group.colours': 'Colori',
  'export.optimize.group.styles': 'Stili',
  'export.optimize.group.structure': 'Struttura',
  'export.optimize.group.attributes': 'Attributi',
  'export.optimize.plugin.removeDoctype': 'Rimuovi doctype',
  'export.optimize.plugin.removeDoctypeHint': 'Rimuove la riga <!DOCTYPE>, superflua nei file SVG.',
  'export.optimize.plugin.removeXMLProcInst': 'Rimuovi dichiarazione XML',
  'export.optimize.plugin.removeXMLProcInstHint': 'Rimuove la riga iniziale <?xml …?>.',
  'export.optimize.plugin.removeComments': 'Rimuovi commenti',
  'export.optimize.plugin.removeCommentsHint': 'Rimuove i commenti del tipo <!-- comments -->.',
  'export.optimize.plugin.removeMetadata': 'Rimuovi metadati',
  'export.optimize.plugin.removeMetadataHint':
    'Rimuove gli elementi <metadata> con i dati di creazione e di licenza.',
  'export.optimize.plugin.removeEditorsNSData': 'Rimuovi dati degli editor',
  'export.optimize.plugin.removeEditorsNSDataHint':
    'Rimuove gli attributi e gli elementi che Inkscape, Illustrator e altri editor aggiungono per uso interno.',
  'export.optimize.plugin.removeTitle': 'Rimuovi titolo',
  'export.optimize.plugin.removeTitleHint':
    'Rimuove <title>, usato dai lettori di schermo e dai suggerimenti al passaggio del puntatore. Conservalo per rendere il disegno accessibile.',
  'export.optimize.plugin.removeDesc': 'Rimuovi descrizioni vuote',
  'export.optimize.plugin.removeDescHint':
    'Rimuove gli elementi <desc> vuoti o che indicano solo l’app con cui è stato creato il file.',
  'export.optimize.plugin.removeDimensions': 'Rimuovi larghezza e altezza',
  'export.optimize.plugin.removeDimensionsHint':
    'Rimuove larghezza e altezza e conserva il viewBox, così il disegno si adatta al suo contenitore.',
  'export.optimize.plugin.removeViewBox': 'Rimuovi viewBox',
  'export.optimize.plugin.removeViewBoxHint':
    'Rimuove il viewBox se corrisponde a larghezza e altezza. Il disegno perde la possibilità di adattarsi al contenitore.',
  'export.optimize.plugin.cleanupIds': 'Abbrevia ID',
  'export.optimize.plugin.cleanupIdsHint':
    'Abbrevia gli ID e rimuove quelli inutilizzati. Conserva gli ID che potrebbero essere usati da un foglio di stile o da uno script.',
  'export.optimize.plugin.cleanupNumericValues': 'Arrotonda numeri',
  'export.optimize.plugin.cleanupNumericValuesHint':
    'Arrotonda i numeri alla precisione scelta e omette le unità predefinite, come px.',
  'export.optimize.plugin.cleanupListOfValues': 'Arrotonda elenchi di numeri',
  'export.optimize.plugin.cleanupListOfValuesHint':
    'Arrotonda i numeri anche negli elenchi, ad esempio nei punti, nel viewBox e nei valori dei tratteggi.',
  'export.optimize.plugin.convertPathData': 'Abbrevia dati dei tracciati',
  'export.optimize.plugin.convertPathDataHint':
    'Scrive i dati dei tracciati con comandi relativi più brevi e li arrotonda alla precisione scelta.',
  'export.optimize.plugin.convertTransform': 'Abbrevia trasformazioni',
  'export.optimize.plugin.convertTransformHint':
    'Combina e abbrevia gli elenchi di trasformazioni.',
  'export.optimize.plugin.convertShapeToPath': 'Converti forme in tracciati',
  'export.optimize.plugin.convertShapeToPathHint':
    'Converte rettangoli, linee e poligoni in tracciati. L’opzione è disattivata per impostazione predefinita perché blocca l’animazione delle forme convertite.',
  'export.optimize.plugin.convertEllipseToCircle': 'Converti ellissi in cerchi',
  'export.optimize.plugin.convertEllipseToCircleHint':
    'Scrive le ellissi con raggi uguali come cerchi.',
  'export.optimize.plugin.mergePaths': 'Unisci tracciati',
  'export.optimize.plugin.mergePathsHint':
    'Unisce i tracciati adiacenti con lo stesso aspetto in un unico tracciato.',
  'export.optimize.plugin.convertColors': 'Abbrevia codici colore',
  'export.optimize.plugin.convertColorsHint':
    'Scrive i colori nella forma più breve, ad esempio #f00.',
  'export.optimize.plugin.convertOneStopGradients': 'Usa colori per le sfumature a un punto',
  'export.optimize.plugin.convertOneStopGradientsHint':
    'Se una sfumatura ha un solo punto colore, la sostituisce con il colore di quel punto.',
  'export.optimize.plugin.mergeStyles': 'Unisci elementi di stile',
  'export.optimize.plugin.mergeStylesHint': 'Unisce più elementi <style> in uno solo.',
  'export.optimize.plugin.inlineStyles': 'Sposta stili negli elementi',
  'export.optimize.plugin.inlineStylesHint':
    'Sposta le regole CSS che corrispondono a un solo elemento nel suo attributo style. L’opzione è disattivata per impostazione predefinita perché può cambiare l’aspetto del disegno.',
  'export.optimize.plugin.minifyStyles': 'Minifica stili',
  'export.optimize.plugin.minifyStylesHint':
    'Abbrevia il CSS negli elementi <style> e negli attributi style. Conserva le animazioni.',
  'export.optimize.plugin.convertStyleToAttrs': 'Converti stili in attributi',
  'export.optimize.plugin.convertStyleToAttrsHint':
    'Scrive le proprietà di stile come attributi quando occupano meno spazio.',
  'export.optimize.plugin.collapseGroups': 'Semplifica gruppi',
  'export.optimize.plugin.collapseGroupsHint':
    'Rimuove i gruppi superflui. L’opzione è disattivata per impostazione predefinita perché compromette l’animazione dei personaggi che usano le ossa.',
  'export.optimize.plugin.moveElemsAttrsToGroup': 'Sposta attributi comuni nel gruppo',
  'export.optimize.plugin.moveElemsAttrsToGroupHint':
    'Sposta nel gruppo gli attributi condivisi da tutti i suoi elementi figli.',
  'export.optimize.plugin.moveGroupAttrsToElems': 'Sposta trasformazioni negli elementi figli',
  'export.optimize.plugin.moveGroupAttrsToElemsHint':
    'Sposta una trasformazione del gruppo nei suoi tracciati.',
  'export.optimize.plugin.removeHiddenElems': 'Rimuovi elementi nascosti',
  'export.optimize.plugin.removeHiddenElemsHint':
    'Rimuove gli elementi invisibili. L’opzione è disattivata per impostazione predefinita perché rimuove anche le forme inizialmente nascoste che compaiono in dissolvenza.',
  'export.optimize.plugin.removeEmptyContainers': 'Rimuovi gruppi vuoti',
  'export.optimize.plugin.removeEmptyContainersHint':
    'Rimuove i gruppi e gli altri contenitori vuoti.',
  'export.optimize.plugin.removeUselessDefs': 'Rimuovi definizioni inutilizzate',
  'export.optimize.plugin.removeUselessDefsHint':
    'Rimuove sfumature, motivi e altre definizioni inutilizzate.',
  'export.optimize.plugin.removeEmptyText': 'Rimuovi testo vuoto',
  'export.optimize.plugin.removeEmptyTextHint': 'Rimuove gli elementi di testo senza contenuto.',
  'export.optimize.plugin.sortDefsChildren': 'Ordina definizioni',
  'export.optimize.plugin.sortDefsChildrenHint':
    'Ordina le definizioni per migliorare la compressione del file.',
  'export.optimize.plugin.cleanupAttrs': 'Sistema gli spazi negli attributi',
  'export.optimize.plugin.cleanupAttrsHint':
    'Rimuove le interruzioni di riga e gli spazi superflui nei valori degli attributi.',
  'export.optimize.plugin.removeDeprecatedAttrs': 'Rimuovi attributi obsoleti',
  'export.optimize.plugin.removeDeprecatedAttrsHint':
    'Rimuove gli attributi che SVG non definisce più, se non hanno effetto.',
  'export.optimize.plugin.removeUnknownsAndDefaults': 'Rimuovi attributi sconosciuti o predefiniti',
  'export.optimize.plugin.removeUnknownsAndDefaultsHint':
    'Rimuove gli attributi non riconosciuti da SVG e quelli impostati sul valore predefinito.',
  'export.optimize.plugin.removeNonInheritableGroupAttrs': 'Rimuovi attributi superflui dei gruppi',
  'export.optimize.plugin.removeNonInheritableGroupAttrsHint':
    'Rimuove gli attributi dei gruppi che gli elementi figli non possono ereditare.',
  'export.optimize.plugin.removeUselessStrokeAndFill': 'Rimuovi contorno e riempimento superflui',
  'export.optimize.plugin.removeUselessStrokeAndFillHint':
    'Rimuove le impostazioni di contorno e riempimento che non disegnano nulla.',
  'export.optimize.plugin.cleanupEnableBackground': 'Rimuovi enable-background',
  'export.optimize.plugin.cleanupEnableBackgroundHint':
    'Rimuove il vecchio attributo enable-background quando nessun filtro lo richiede.',
  'export.optimize.plugin.removeEmptyAttrs': 'Rimuovi attributi vuoti',
  'export.optimize.plugin.removeEmptyAttrsHint': 'Rimuove gli attributi con un valore vuoto.',
  'export.optimize.plugin.removeUnusedNS': 'Rimuovi namespace inutilizzati',
  'export.optimize.plugin.removeUnusedNSHint':
    'Rimuove le dichiarazioni di namespace inutilizzate.',
  'export.optimize.plugin.sortAttrs': 'Ordina attributi',
  'export.optimize.plugin.sortAttrsHint':
    'Scrive gli attributi in un ordine fisso per migliorare la compressione del file.',
  'export.optimize.plugin.removeXlink': 'Usa href al posto di xlink:href',
  'export.optimize.plugin.removeXlinkHint':
    'Scrive i collegamenti con href, supportato dai browser attuali. I visualizzatori molto vecchi richiedono xlink:href.',
} satisfies Record<OptimizeKey, string>
