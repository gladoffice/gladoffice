// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  openIdle:
    'Эта страница открывает файлы, которые другие сайты отправляют в GladOffice. Сейчас ни один сайт ничего не отправляет.',
  openHome: 'Перейти в GladOffice',
  openWaiting: 'Ожидание файла с {site}…',
  openAsk: '{site} хочет открыть {name} в GladOffice',
  openAskMore:
    'Файл открывается на этом устройстве. Когда вы сохраните его в GladOffice, изменённый файл вернётся на {site}.',
  openOpen: 'Открыть',
  openCancel: 'Отмена',
  openDone: 'Готово. Эту вкладку можно закрыть.',
  openKeep: 'Не закрывайте эту вкладку во время редактирования',
  openKeepMore:
    '{name} открыт в новой вкладке. Когда вы сохраните его там, он вернётся на {site} через эту вкладку.',
  openAgain: 'Открыть снова',
  openDownloadAsk: 'Скачать {name} с {site} и открыть в GladOffice?',
  openDownloadMore: '{site} увидит, что вы скачали файл. Ваши изменения туда не вернутся.',
  openDownload: 'Скачать',
  openLoading: 'Скачивание {name} с {site}…',
  openReady: '{name} скачан',
  openKeepHere: '{name} открыт в новой вкладке. Эту можно закрыть.',
  openFailed:
    'Не удалось скачать {name}. Возможно, файла больше нет, или {site} не разрешает другим сайтам читать его.',
  openTryAgain: 'Повторить',
  sentGone: 'Файла там больше нет. Откройте его с сайта ещё раз.',
  sentSavesBack: 'При сохранении {name} отправляется обратно на {site}.',
  send_closed:
    'Вкладка, связывающая этот файл с {site}, закрыта, поэтому отправить его назад нельзя. Изменения сохранены на этом устройстве.',
  send_refused: '{site} не принял файл. Изменения сохранены на этом устройстве.',
  send_silent: '{site} не подтвердил получение файла. Изменения сохранены на этом устройстве.',
} satisfies Record<keyof typeof en, string>
