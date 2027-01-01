// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  signInWith: 'Войти через {service}',
  useToken: 'Использовать токен доступа',
  signedInAs: 'Выполнен вход: {name}',
  signedIn: 'Вход выполнен',
  signOut: 'Выйти',
  enterCode: 'Введите этот код на GitHub:',
  copy: 'Копировать',
  copied: 'Скопировано',
  openService: 'Открыть {service}',
  waiting: 'Ожидание {service}…',
  cancel: 'Отмена',
  goBack: 'Вернитесь в GladOffice. Эту страницу можно закрыть.',
  session: 'Системная связка ключей недоступна: вход сохраняется, пока вы не закроете GladOffice.',
  failedDenied: 'Во входе отказано.',
  failedExpired: 'Время на вход истекло. Повторите попытку.',
  failedPort:
    'Другая программа на этом компьютере блокирует вход. Закройте её или используйте токен доступа.',
  failedOffline: 'Не удалось связаться с {service}. Проверьте подключение.',
  failedBusy: '{service} сейчас перегружен. Повторите попытку позже.',
  failed: 'Не удалось войти: {error}',
  signedOut: 'Сеанс входа завершён. Войдите снова.',
  repository: 'Репозиторий',
  chooseRepository: 'Выберите репозиторий',
  loading: 'Загрузка…',
  createRepository: 'Создать репозиторий',
  allowRepository: 'Разрешить GladOffice использовать репозиторий',
  noRepository:
    'GladOffice пока не может использовать ни один репозиторий. Выберите его на GitHub или сначала создайте.',
  repositoryRefused:
    'GladOffice не может записывать в этот репозиторий. Выберите его с помощью «Разрешить GladOffice использовать репозиторий».',
  account: 'Учётная запись',
  chooseAccount: 'Выберите учётную запись',
  accountRefused:
    'Cloudflare не разрешил это действие. Выйдите, затем войдите в нужную учётную запись.',
  tokenPage: 'Открыть страницу токенов на GitHub',
  tokenRepository: 'Выберите там репозиторий и создайте токен.',
  tokenPaste: 'Вставьте токен сюда.',
  importSteps: 'Выберите там GitHub и {repository}, затем нажмите Save and Deploy.',
} satisfies Record<keyof typeof en, string>
