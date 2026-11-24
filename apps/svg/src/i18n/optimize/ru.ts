// SPDX-License-Identifier: Apache-2.0
import type { OptimizeKey } from './en'

export default {
  'export.optimize.notice':
    'Компактный SVG для веба. При повторном открытии временная шкала, кости и названия слоёв не восстановятся.',
  'export.optimize.precision': 'Точность',
  'export.optimize.precisionHint':
    'Число знаков после запятой в координатах и размерах. Сокращение числа знаков уменьшает файл, но слишком грубое округление заметно смещает точки.',
  'export.optimize.transformPrecision': 'Точность преобразований',
  'export.optimize.transformPrecisionHint':
    'Число знаков после запятой в преобразованиях и матрицах контуров.',
  'export.optimize.multipass': 'Многопроходная оптимизация',
  'export.optimize.multipassHint': 'Повторяет оптимизацию, пока размер файла уменьшается.',
  'export.optimize.pretty': 'Форматировать разметку',
  'export.optimize.prettyHint':
    'Добавляет отступы для удобства чтения разметки. Размер файла увеличивается.',
  'export.optimize.indent': 'Отступ',
  'export.optimize.advanced': 'Дополнительно',
  'export.optimize.reset': 'Вернуть настройки по умолчанию',
  'export.optimize.info': 'Сведения о параметре «{option}»',
  'export.optimize.group.document': 'Документ',
  'export.optimize.group.ids': 'Идентификаторы',
  'export.optimize.group.numbers': 'Числа и контуры',
  'export.optimize.group.colours': 'Цвета',
  'export.optimize.group.styles': 'Стили',
  'export.optimize.group.structure': 'Структура',
  'export.optimize.group.attributes': 'Атрибуты',
  'export.optimize.plugin.removeDoctype': 'Удалить DOCTYPE',
  'export.optimize.plugin.removeDoctypeHint': 'Удаляет строку <!DOCTYPE>, которая не нужна в SVG.',
  'export.optimize.plugin.removeXMLProcInst': 'Удалить объявление XML',
  'export.optimize.plugin.removeXMLProcInstHint': 'Удаляет строку <?xml …?> в начале файла.',
  'export.optimize.plugin.removeComments': 'Удалить комментарии',
  'export.optimize.plugin.removeCommentsHint': 'Удаляет <!-- comments -->.',
  'export.optimize.plugin.removeMetadata': 'Удалить метаданные',
  'export.optimize.plugin.removeMetadataHint':
    'Удаляет элементы <metadata> со сведениями о создании файла и его лицензии.',
  'export.optimize.plugin.removeEditorsNSData': 'Удалить данные редакторов',
  'export.optimize.plugin.removeEditorsNSDataHint':
    'Удаляет служебные атрибуты и элементы Inkscape, Illustrator и других редакторов.',
  'export.optimize.plugin.removeTitle': 'Удалить заголовок',
  'export.optimize.plugin.removeTitleHint':
    'Удаляет <title>, текст из которого используют программы чтения с экрана и всплывающие подсказки. Сохраните элемент, чтобы изображение оставалось доступным.',
  'export.optimize.plugin.removeDesc': 'Удалить пустые описания',
  'export.optimize.plugin.removeDescHint':
    'Удаляет элементы <desc>, которые пусты или только указывают, в каком приложении создан файл.',
  'export.optimize.plugin.removeDimensions': 'Удалить ширину и высоту',
  'export.optimize.plugin.removeDimensionsHint':
    'Удаляет ширину и высоту, сохраняя viewBox. Изображение масштабируется по размеру контейнера.',
  'export.optimize.plugin.removeViewBox': 'Удалить viewBox',
  'export.optimize.plugin.removeViewBoxHint':
    'Удаляет viewBox, если он соответствует ширине и высоте. Изображение перестаёт масштабироваться.',
  'export.optimize.plugin.cleanupIds': 'Сократить идентификаторы',
  'export.optimize.plugin.cleanupIdsHint':
    'Сокращает идентификаторы и удаляет неиспользуемые. Идентификаторы, на которые могут ссылаться таблицы стилей или скрипты, сохраняются.',
  'export.optimize.plugin.cleanupNumericValues': 'Округлить числа',
  'export.optimize.plugin.cleanupNumericValuesHint':
    'Округляет числа до заданной точности и убирает единицы измерения по умолчанию, например px.',
  'export.optimize.plugin.cleanupListOfValues': 'Округлить числа в списках',
  'export.optimize.plugin.cleanupListOfValuesHint':
    'Округляет числа и в списках, например в координатах точек, значениях viewBox и длинах штрихов и промежутков.',
  'export.optimize.plugin.convertPathData': 'Сократить данные контуров',
  'export.optimize.plugin.convertPathDataHint':
    'Использует относительные и более короткие команды контуров, округляя числа до заданной точности.',
  'export.optimize.plugin.convertTransform': 'Сократить запись преобразований',
  'export.optimize.plugin.convertTransformHint': 'Объединяет и сокращает списки преобразований.',
  'export.optimize.plugin.convertShapeToPath': 'Преобразовать фигуры в контуры',
  'export.optimize.plugin.convertShapeToPathHint':
    'Преобразует прямоугольники, линии и многоугольники в контуры. По умолчанию выключено, так как анимированная фигура перестанет двигаться.',
  'export.optimize.plugin.convertEllipseToCircle': 'Преобразовать эллипсы в круги',
  'export.optimize.plugin.convertEllipseToCircleHint':
    'Заменяет эллипсы с равными радиусами кругами.',
  'export.optimize.plugin.mergePaths': 'Объединить контуры',
  'export.optimize.plugin.mergePathsHint': 'Объединяет соседние контуры с одинаковым оформлением.',
  'export.optimize.plugin.convertColors': 'Сократить запись цветов',
  'export.optimize.plugin.convertColorsHint':
    'Записывает цвета в самом коротком виде, например #f00.',
  'export.optimize.plugin.convertOneStopGradients': 'Заменить градиенты с одной точкой цветом',
  'export.optimize.plugin.convertOneStopGradientsHint':
    'Заменяет градиент с одной точкой цветом этой точки.',
  'export.optimize.plugin.mergeStyles': 'Объединить элементы стилей',
  'export.optimize.plugin.mergeStylesHint': 'Объединяет несколько элементов <style> в один.',
  'export.optimize.plugin.inlineStyles': 'Перенести стили в элементы',
  'export.optimize.plugin.inlineStylesHint':
    'Переносит правила CSS, которые применяются к одному элементу, в его атрибут style. По умолчанию выключено, так как внешний вид изображения может измениться.',
  'export.optimize.plugin.minifyStyles': 'Сократить стили',
  'export.optimize.plugin.minifyStylesHint':
    'Сокращает CSS в элементах <style> и атрибутах style. Анимация сохраняется.',
  'export.optimize.plugin.convertStyleToAttrs': 'Преобразовать стили в атрибуты',
  'export.optimize.plugin.convertStyleToAttrsHint':
    'Записывает свойства стилей как атрибуты, если такая запись короче.',
  'export.optimize.plugin.collapseGroups': 'Удалить лишние группы',
  'export.optimize.plugin.collapseGroupsHint':
    'Удаляет лишние группы. По умолчанию выключено, так как нарушает анимацию персонажей с костями.',
  'export.optimize.plugin.moveElemsAttrsToGroup': 'Перенести общие атрибуты в группы',
  'export.optimize.plugin.moveElemsAttrsToGroupHint':
    'Переносит атрибуты, общие для всех дочерних элементов, в их группу.',
  'export.optimize.plugin.moveGroupAttrsToElems': 'Перенести преобразования групп в их элементы',
  'export.optimize.plugin.moveGroupAttrsToElemsHint':
    'Переносит преобразование группы на её контуры.',
  'export.optimize.plugin.removeHiddenElems': 'Удалить скрытые элементы',
  'export.optimize.plugin.removeHiddenElemsHint':
    'Удаляет невидимые элементы. По умолчанию выключено, так как удаляет и фигуры, которые плавно появляются в ходе анимации.',
  'export.optimize.plugin.removeEmptyContainers': 'Удалить пустые группы',
  'export.optimize.plugin.removeEmptyContainersHint':
    'Удаляет группы и другие контейнеры, в которых ничего нет.',
  'export.optimize.plugin.removeUselessDefs': 'Удалить неиспользуемые определения',
  'export.optimize.plugin.removeUselessDefsHint':
    'Удаляет неиспользуемые градиенты, узоры и другие определения.',
  'export.optimize.plugin.removeEmptyText': 'Удалить пустой текст',
  'export.optimize.plugin.removeEmptyTextHint': 'Удаляет текстовые элементы без текста.',
  'export.optimize.plugin.sortDefsChildren': 'Отсортировать определения',
  'export.optimize.plugin.sortDefsChildrenHint':
    'Упорядочивает определения, чтобы файл лучше сжимался.',
  'export.optimize.plugin.cleanupAttrs': 'Убрать лишние пробелы в атрибутах',
  'export.optimize.plugin.cleanupAttrsHint':
    'Удаляет переносы строк и лишние пробелы в значениях атрибутов.',
  'export.optimize.plugin.removeDeprecatedAttrs': 'Удалить устаревшие атрибуты',
  'export.optimize.plugin.removeDeprecatedAttrsHint':
    'Удаляет атрибуты, исключённые из стандарта SVG, если они ни на что не влияют.',
  'export.optimize.plugin.removeUnknownsAndDefaults':
    'Удалить неизвестные атрибуты и атрибуты по умолчанию',
  'export.optimize.plugin.removeUnknownsAndDefaultsHint':
    'Удаляет атрибуты, которых нет в SVG, а также атрибуты со значениями по умолчанию.',
  'export.optimize.plugin.removeNonInheritableGroupAttrs': 'Удалить ненаследуемые атрибуты групп',
  'export.optimize.plugin.removeNonInheritableGroupAttrsHint':
    'Удаляет атрибуты групп, которые не могут наследоваться их дочерними элементами.',
  'export.optimize.plugin.removeUselessStrokeAndFill': 'Удалить лишние обводки и заливки',
  'export.optimize.plugin.removeUselessStrokeAndFillHint':
    'Удаляет параметры обводки и заливки, которые ничего не добавляют к изображению.',
  'export.optimize.plugin.cleanupEnableBackground': 'Удалить enable-background',
  'export.optimize.plugin.cleanupEnableBackgroundHint':
    'Удаляет устаревший атрибут enable-background там, где он не нужен ни одному фильтру.',
  'export.optimize.plugin.removeEmptyAttrs': 'Удалить пустые атрибуты',
  'export.optimize.plugin.removeEmptyAttrsHint': 'Удаляет атрибуты с пустыми значениями.',
  'export.optimize.plugin.removeUnusedNS': 'Удалить неиспользуемые пространства имён',
  'export.optimize.plugin.removeUnusedNSHint':
    'Удаляет объявления неиспользуемых пространств имён.',
  'export.optimize.plugin.sortAttrs': 'Отсортировать атрибуты',
  'export.optimize.plugin.sortAttrsHint':
    'Записывает атрибуты в одном и том же порядке, чтобы файл лучше сжимался.',
  'export.optimize.plugin.removeXlink': 'Заменить xlink:href на href',
  'export.optimize.plugin.removeXlinkHint':
    'Записывает ссылки как href, который поддерживают современные браузеры. Очень старым программам просмотра нужен xlink:href.',
} satisfies Record<OptimizeKey, string>
