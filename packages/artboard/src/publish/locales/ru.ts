// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  'Site name': 'Имя сайта',
  'API token': 'API-токен',
  'It needs these permissions: Workers Scripts, Edit, and Account Settings, Read.':
    'Ему нужны разрешения: Workers Scripts, Edit, и Account Settings, Read.',
  'Create a token': 'Создать токен',
  'Anyone on the internet can open the site.': 'Открыть сайт сможет любой пользователь интернета.',
  Publish: 'Опубликовать',
  'Publishing…': 'Публикация…',
  'Preparing the files…': 'Подготовка файлов…',
  '{done} of {total} files sent': 'Отправлено файлов: {done} из {total}',
  'Forget token': 'Забыть токен',
  'The token could not be removed: {error}': 'Не удалось удалить токен: {error}',
  'Your website is online.': 'Ваш сайт опубликован в интернете.',
  'A new address can take a minute to answer.':
    'Новый адрес может начать отвечать только через минуту.',
  Open: 'Открыть',
  'The system keychain is not available: the token is kept until you close GladOffice.':
    'Системная связка ключей недоступна: токен хранится, пока вы не закроете GladOffice.',
  'Use small letters, digits and hyphens for the name, with no hyphen at the ends.':
    'Используйте в имени строчные буквы, цифры и дефисы, без дефиса в начале и в конце.',
  'Cloudflare did not accept the token.': 'Cloudflare не принял токен.',
  'The token lacks a permission.': 'У токена не хватает разрешения.',
  'The token reaches several accounts. Create one for a single account.':
    'Токен даёт доступ к нескольким аккаунтам. Создайте токен только для одного.',
  'Your Cloudflare account has no workers.dev address yet. Open Workers & Pages in its dashboard once, then try again.':
    'У вашего аккаунта Cloudflare ещё нет адреса workers.dev. Один раз откройте Workers & Pages в панели управления Cloudflare и повторите попытку.',
  'Your account already has a Worker with this name, and this document did not publish it. Choose another name.':
    'В вашем аккаунте уже есть Worker с таким именем, и опубликован он не из этого документа. Выберите другое имя.',
  'Cloudflare takes files of up to 25 MB: {file}':
    'Cloudflare принимает файлы не больше 25 МБ: {file}',
  'The website has more than 20,000 files.': 'На сайте больше 20 000 файлов.',
  'Cloudflare is busy. Try again later.': 'Cloudflare перегружен. Повторите попытку позже.',
  'Cloudflare could not be reached. Check your connection.':
    'Не удалось связаться с Cloudflare. Проверьте подключение.',
  'Publishing failed: {error}': 'Не удалось опубликовать: {error}',
  'Give it only this repository, with the permissions Contents and Workflows, Read and write.':
    'Дайте ему доступ только к этому репозиторию с разрешениями Contents и Workflows, Read and write.',
  'Give it only this repository, with the permission Contents, Read and write.':
    'Дайте ему доступ только к этому репозиторию с разрешением Contents, Read and write.',
  'Write the repository as owner/name.': 'Укажите репозиторий в формате owner/name.',
  'The repository has no such branch. Leave the field empty for its default branch.':
    'В репозитории нет такой ветки. Оставьте поле пустым, чтобы использовать ветку по умолчанию.',
  'Use letters, digits, dots, hyphens and slashes for the folder.':
    'Используйте в пути к папке буквы, цифры, точки, дефисы и косые черты.',
  'GitHub did not accept the token.': 'GitHub не принял токен.',
  'GitHub does not show this repository to the token. Check its name and the token.':
    'GitHub не показывает этому токену такой репозиторий. Проверьте имя репозитория и токен.',
  'The branch is protected. Choose another branch.': 'Ветка защищена. Выберите другую ветку.',
  'The repository has files that are not from this website ({file}), and nothing was changed. Choose another repository or a new folder in it.':
    'В репозитории есть файлы не с этого сайта ({file}), поэтому ничего не изменено. Выберите другой репозиторий или новую папку в нём.',
  'The website of another document is here. Choose another repository or a new folder in it.':
    'Здесь находится сайт другого документа. Выберите другой репозиторий или новую папку в нём.',
  'GitHub takes files of up to 100 MB: {file}': 'GitHub принимает файлы не больше 100 МБ: {file}',
  'The repository has too many files.': 'В репозитории слишком много файлов.',
  'GitHub is busy or asks for a pause. Try again later.':
    'GitHub перегружен или просит сделать паузу. Повторите попытку позже.',
  'GitHub could not be reached. Check your connection.':
    'Не удалось связаться с GitHub. Проверьте подключение.',
  'The website is in your GitHub repository.': 'Сайт находится в вашем репозитории GitHub.',
  'The repository already has this version of the website.':
    'В репозитории уже есть эта версия сайта.',
  Repository: 'Репозиторий',
  'GitHub token': 'Токен GitHub',
  'Remember the token in this browser, unencrypted':
    'Запомнить токен в этом браузере без шифрования',
  Options: 'Параметры',
  Branch: 'Ветка',
  'Default branch': 'Ветка по умолчанию',
  'Folder in the repository': 'Папка в репозитории',
  'Publish as': 'Опубликовать как',
  'Website files': 'Файлы сайта',
  'Astro project': 'Проект Astro',
  'Hugo project': 'Проект Hugo',
  'Publish with GitHub Actions': 'Опубликовать через GitHub Actions',
  'Everyone can see the files of a public repository.': 'Файлы публичного репозитория видны всем.',
  'Only once: add the secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID to the repository, then run the workflow again. After that every Publish updates the website.':
    'Только один раз: добавьте в репозиторий секреты CLOUDFLARE_API_TOKEN и CLOUDFLARE_ACCOUNT_ID, затем снова запустите рабочий процесс. После этого каждая публикация будет обновлять сайт.',
  'Add the secrets': 'Добавить секреты',
  'Only once: in Cloudflare, create an application from this repository. After that every Publish updates the website.':
    'Только один раз: создайте в Cloudflare приложение из этого репозитория. После этого каждая публикация будет обновлять сайт.',
  'Project name': 'Название проекта',
  'Build command': 'Команда сборки',
  'Root directory': 'Корневой каталог',
  'Articles changed in the repository, left as they are: {count}':
    'Статьи, изменённые в репозитории и оставленные как есть: {count}',
  'Edit articles…': 'Редактировать статьи…',
} satisfies Record<keyof typeof en, string>
