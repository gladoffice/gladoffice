// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  cloudGoOnAsk: 'Google Drive откроется в отдельном окне.',
  cloudGoOn: 'Далее',
  cloudWaiting: 'Продолжите в окне Google. Когда закончите, оно закроется автоматически.',
  cloudWaitingBrowser: 'Go on in your browser. When you are done there, come back here.',
  cloudOpenAgain: 'Открыть окно снова',
  cloudWindowDone: 'Готово. Это окно можно закрыть.',
  cloudSaveWhere: 'Куда сохранить файл в Google Drive?',
  cloudMyDrive: 'Мой диск',
  cloudChooseFolder: 'Выбрать папку…',
  cloudChanged:
    'Файл «{name}» изменился в Google Drive после того, как вы открыли его здесь. Заменить файл вашей версией или сохранить её как копию?',
  cloudSaveCopy: 'Сохранить как копию',
  cloudKept: 'Ваши изменения сохранены на этом устройстве.',
  cloudError_offline: 'Не удалось подключиться к Google Drive. Проверьте подключение к интернету.',
  'cloudError_signed-out': 'Не удалось войти в Google Drive.',
  cloudError_gone:
    'Файла больше нет в Google Drive, или у этого аккаунта Google нет доступа к нему.',
  cloudError_denied: 'Google Drive не разрешает выполнить это действие с данным файлом или папкой.',
  cloudError_busy: 'Google Drive занят. Повторите попытку через несколько минут.',
  cloudError_full: 'В Google Drive закончилось свободное место.',
  'cloudError_google-format':
    'Это документ Google. Скачайте его из Google Drive в формате Office и откройте скачанный файл.',
  'cloudError_too-large':
    'В этом браузере нельзя сохранить в Google Drive файлы размером более 5 MB.',
  cloudError_unconfirmed: 'Google Drive не подтвердил получение файла целиком.',
  cloudError_failed: 'Google Drive вернул ошибку.',
} satisfies Record<keyof typeof en, string>
