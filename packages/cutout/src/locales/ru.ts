// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Удалить фон',
  method: 'Способ',
  oneClick: 'Удалить одним щелчком',
  byColor: 'По цвету',
  original: 'Оригинал',
  result: 'Результат',
  firstUse: 'Однократная загрузка около {size}',
  downloading: 'Загрузка… {percent}%',
  finding: 'Поиск главного объекта…',
  failed: '«Удалить одним щелчком» не работает на этом устройстве. Попробуйте «По цвету».',
  cannotChange: 'Это изображение нельзя изменить здесь.',
  colorToRemove: 'Удаляемый цвет',
  clickColor: 'Щёлкните цвет, который нужно удалить',
  tolerance: 'Допуск',
  fromEdges: 'Только там, где он касается краёв',
  apply: 'Применить',
  cancel: 'Отмена',
  close: 'Закрыть',
} satisfies Record<keyof typeof en, string>
