// SPDX-License-Identifier: Apache-2.0
import type { OptimizeKey } from './en'

export default {
  'export.optimize.notice':
    'Un SVG simple y más pequeño para la web. Al volver a abrirlo, se pierden la línea de tiempo, los huesos y los nombres de las capas.',
  'export.optimize.precision': 'Precisión',
  'export.optimize.precisionHint':
    'Decimales que se conservan en coordenadas y tamaños. Reducirlos ahorra espacio, pero un valor muy bajo desplaza los puntos de forma visible.',
  'export.optimize.transformPrecision': 'Precisión de las transformaciones',
  'export.optimize.transformPrecisionHint':
    'Decimales que se conservan en las transformaciones y las matrices de trazado.',
  'export.optimize.multipass': 'Varias pasadas',
  'export.optimize.multipassHint': 'Repite la optimización hasta que el archivo deja de reducirse.',
  'export.optimize.pretty': 'Formato legible',
  'export.optimize.prettyHint':
    'Aplica sangría al marcado para facilitar la lectura. Esto aumenta el tamaño del archivo.',
  'export.optimize.indent': 'Sangría',
  'export.optimize.advanced': 'Opciones avanzadas',
  'export.optimize.reset': 'Restablecer valores predeterminados',
  'export.optimize.info': 'Acerca de {option}',
  'export.optimize.group.document': 'Documento',
  'export.optimize.group.ids': 'Identificadores',
  'export.optimize.group.numbers': 'Números y trazados',
  'export.optimize.group.colours': 'Colores',
  'export.optimize.group.styles': 'Estilos',
  'export.optimize.group.structure': 'Estructura',
  'export.optimize.group.attributes': 'Atributos',
  'export.optimize.plugin.removeDoctype': 'Eliminar declaración de tipo de documento',
  'export.optimize.plugin.removeDoctypeHint': 'Elimina la línea <!DOCTYPE>, que SVG no necesita.',
  'export.optimize.plugin.removeXMLProcInst': 'Eliminar declaración XML',
  'export.optimize.plugin.removeXMLProcInstHint': 'Elimina la línea inicial <?xml …?>.',
  'export.optimize.plugin.removeComments': 'Eliminar comentarios',
  'export.optimize.plugin.removeCommentsHint': 'Elimina los comentarios <!-- comments -->.',
  'export.optimize.plugin.removeMetadata': 'Eliminar metadatos',
  'export.optimize.plugin.removeMetadataHint':
    'Elimina los elementos <metadata> con datos de autoría y licencia.',
  'export.optimize.plugin.removeEditorsNSData': 'Eliminar datos de los editores',
  'export.optimize.plugin.removeEditorsNSDataHint':
    'Elimina los atributos y elementos que Inkscape, Illustrator y otros editores añaden para su propio uso.',
  'export.optimize.plugin.removeTitle': 'Eliminar título',
  'export.optimize.plugin.removeTitleHint':
    'Elimina <title>, que usan los lectores de pantalla y las descripciones emergentes. Conviene conservarlo para que el gráfico sea accesible.',
  'export.optimize.plugin.removeDesc': 'Eliminar descripciones vacías',
  'export.optimize.plugin.removeDescHint':
    'Elimina los elementos <desc> vacíos o que solo indican con qué aplicación se creó el archivo.',
  'export.optimize.plugin.removeDimensions': 'Eliminar ancho y alto',
  'export.optimize.plugin.removeDimensionsHint':
    'Elimina el ancho y el alto para que la imagen se ajuste a su contenedor. Conserva el viewBox.',
  'export.optimize.plugin.removeViewBox': 'Eliminar viewBox',
  'export.optimize.plugin.removeViewBoxHint':
    'Elimina el viewBox si coincide con el ancho y el alto. La imagen pierde la capacidad de ajustarse al contenedor.',
  'export.optimize.plugin.cleanupIds': 'Acortar identificadores',
  'export.optimize.plugin.cleanupIdsHint':
    'Acorta los identificadores y elimina los que no se usan. Conserva los que podría usar una hoja de estilos o un script.',
  'export.optimize.plugin.cleanupNumericValues': 'Redondear números',
  'export.optimize.plugin.cleanupNumericValuesHint':
    'Redondea los números según la precisión indicada y elimina unidades predeterminadas como px.',
  'export.optimize.plugin.cleanupListOfValues': 'Redondear listas de números',
  'export.optimize.plugin.cleanupListOfValuesHint':
    'También redondea los números de las listas de puntos, del viewBox y de los patrones de guiones.',
  'export.optimize.plugin.convertPathData': 'Acortar datos de trazado',
  'export.optimize.plugin.convertPathDataHint':
    'Escribe los datos del trazado con comandos relativos y más cortos. Redondea los valores según la precisión indicada.',
  'export.optimize.plugin.convertTransform': 'Acortar transformaciones',
  'export.optimize.plugin.convertTransformHint': 'Combina y acorta las listas de transformaciones.',
  'export.optimize.plugin.convertShapeToPath': 'Convertir formas en trazados',
  'export.optimize.plugin.convertShapeToPathHint':
    'Convierte rectángulos, líneas y polígonos en trazados. La opción está desactivada de forma predeterminada porque las formas animadas dejarían de moverse.',
  'export.optimize.plugin.convertEllipseToCircle': 'Convertir elipses en círculos',
  'export.optimize.plugin.convertEllipseToCircleHint':
    'Escribe la elipse como un círculo si sus radios horizontal y vertical son iguales.',
  'export.optimize.plugin.mergePaths': 'Combinar trazados',
  'export.optimize.plugin.mergePathsHint':
    'Une en un solo trazado los trazados contiguos con el mismo aspecto.',
  'export.optimize.plugin.convertColors': 'Acortar colores',
  'export.optimize.plugin.convertColorsHint':
    'Escribe los colores en su forma más corta, por ejemplo, #f00.',
  'export.optimize.plugin.convertOneStopGradients': 'Convertir degradados de una parada en colores',
  'export.optimize.plugin.convertOneStopGradientsHint':
    'Sustituye cada degradado de una sola parada por el color de esa parada.',
  'export.optimize.plugin.mergeStyles': 'Combinar elementos de estilo',
  'export.optimize.plugin.mergeStylesHint': 'Une varios elementos <style> en uno solo.',
  'export.optimize.plugin.inlineStyles': 'Mover estilos a los elementos',
  'export.optimize.plugin.inlineStylesHint':
    'Mueve las reglas CSS que se aplican a un solo elemento a su atributo style. La opción está desactivada de forma predeterminada porque puede cambiar el aspecto del dibujo.',
  'export.optimize.plugin.minifyStyles': 'Minificar estilos',
  'export.optimize.plugin.minifyStylesHint':
    'Acorta el CSS en los elementos <style> y en los atributos style. Conserva las animaciones.',
  'export.optimize.plugin.convertStyleToAttrs': 'Convertir estilos en atributos',
  'export.optimize.plugin.convertStyleToAttrsHint':
    'Escribe las propiedades de estilo como atributos si así ocupan menos espacio.',
  'export.optimize.plugin.collapseGroups': 'Simplificar grupos',
  'export.optimize.plugin.collapseGroupsHint':
    'Elimina los grupos redundantes. La opción está desactivada de forma predeterminada porque puede estropear la animación de personajes con huesos.',
  'export.optimize.plugin.moveElemsAttrsToGroup': 'Mover atributos comunes a los grupos',
  'export.optimize.plugin.moveElemsAttrsToGroupHint':
    'Mueve al grupo los atributos que comparten todos sus elementos hijos.',
  'export.optimize.plugin.moveGroupAttrsToElems': 'Mover transformaciones del grupo a sus hijos',
  'export.optimize.plugin.moveGroupAttrsToElemsHint':
    'Mueve una transformación del grupo a sus trazados.',
  'export.optimize.plugin.removeHiddenElems': 'Eliminar elementos ocultos',
  'export.optimize.plugin.removeHiddenElemsHint':
    'Elimina los elementos invisibles. La opción está desactivada de forma predeterminada porque también elimina las formas ocultas que aparecen gradualmente.',
  'export.optimize.plugin.removeEmptyContainers': 'Eliminar grupos vacíos',
  'export.optimize.plugin.removeEmptyContainersHint':
    'Elimina los grupos y otros contenedores vacíos.',
  'export.optimize.plugin.removeUselessDefs': 'Eliminar definiciones sin usar',
  'export.optimize.plugin.removeUselessDefsHint':
    'Elimina los degradados, patrones y demás definiciones que no se usan.',
  'export.optimize.plugin.removeEmptyText': 'Eliminar texto vacío',
  'export.optimize.plugin.removeEmptyTextHint':
    'Elimina los elementos de texto que no tienen contenido.',
  'export.optimize.plugin.sortDefsChildren': 'Ordenar definiciones',
  'export.optimize.plugin.sortDefsChildrenHint':
    'Ordena las definiciones para que el archivo se comprima mejor.',
  'export.optimize.plugin.cleanupAttrs': 'Limpiar espacios en atributos',
  'export.optimize.plugin.cleanupAttrsHint':
    'Elimina los saltos de línea y los espacios sobrantes en los valores de atributos.',
  'export.optimize.plugin.removeDeprecatedAttrs': 'Eliminar atributos obsoletos',
  'export.optimize.plugin.removeDeprecatedAttrsHint':
    'Elimina los atributos que SVG ya no define cuando no tienen efecto.',
  'export.optimize.plugin.removeUnknownsAndDefaults':
    'Eliminar atributos desconocidos y predeterminados',
  'export.optimize.plugin.removeUnknownsAndDefaultsHint':
    'Elimina los atributos que SVG no reconoce y los que tienen su valor predeterminado.',
  'export.optimize.plugin.removeNonInheritableGroupAttrs': 'Eliminar atributos de grupo sin efecto',
  'export.optimize.plugin.removeNonInheritableGroupAttrsHint':
    'Elimina los atributos de grupo que sus elementos hijos no pueden heredar.',
  'export.optimize.plugin.removeUselessStrokeAndFill': 'Eliminar trazo y relleno sin efecto',
  'export.optimize.plugin.removeUselessStrokeAndFillHint':
    'Elimina los ajustes de trazo y relleno que no dibujan nada.',
  'export.optimize.plugin.cleanupEnableBackground': 'Eliminar enable-background',
  'export.optimize.plugin.cleanupEnableBackgroundHint':
    'Elimina el atributo antiguo enable-background cuando ningún filtro lo necesita.',
  'export.optimize.plugin.removeEmptyAttrs': 'Eliminar atributos vacíos',
  'export.optimize.plugin.removeEmptyAttrsHint': 'Elimina los atributos con valor vacío.',
  'export.optimize.plugin.removeUnusedNS': 'Eliminar espacios de nombres sin usar',
  'export.optimize.plugin.removeUnusedNSHint':
    'Elimina las declaraciones de espacios de nombres que no se usan.',
  'export.optimize.plugin.sortAttrs': 'Ordenar atributos',
  'export.optimize.plugin.sortAttrsHint':
    'Escribe los atributos en un orden fijo para que el archivo se comprima mejor.',
  'export.optimize.plugin.removeXlink': 'Sustituir xlink:href por href',
  'export.optimize.plugin.removeXlinkHint':
    'Escribe los enlaces solo con href, que los navegadores actuales reconocen. Los visores muy antiguos necesitan xlink:href.',
} satisfies Record<OptimizeKey, string>
