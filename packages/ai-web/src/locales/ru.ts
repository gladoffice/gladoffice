// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'Поставщик ИИ и настройки локального ключа',
  byokTitle: 'Используйте свой ключ',
  byokNote:
    'У GladOffice нет сервера ИИ, аккаунта или кредитов. С выбранным поставщиком связываются только кнопки «Отправить» и «Проверить подключение», и он может брать плату за использование.',
  provider: 'Поставщик',
  customProvider: 'Свой, совместимый с OpenAI',
  customBaseUrl: 'Базовый URL своего API',
  hostsLabel: 'Другие хосты, к которым приложение может подключаться (по одному в строке)',
  hostsNote: 'Добавленные хосты вступят в силу после перезагрузки страницы.',
  hostNotAllowed:
    'Этой странице не разрешено подключаться к {host}. Добавьте его в поле «Другие хосты, к которым приложение может подключаться», затем перезагрузите страницу.',
  modelId: 'ID модели',
  modelPlaceholder: 'Укажите ID модели вашего поставщика',
  apiKey: 'API-ключ',
  remember: 'Запомнить мой ключ в этом браузере',
  rememberNote:
    'Не отмечено: только в памяти, ключ стирается при закрытии или перезагрузке страницы. Отмечено: хранится без шифрования в этом профиле браузера, пока вы его не забудете или не очистите данные сайта. Скрипты этого источника и расширения браузера могут получить к нему доступ. Никогда не используйте общий ключ.',
  useSettings: 'Применить эти настройки',
  forgetKey: 'Забыть ключ',
  askTitle: 'Спросить ИИ',
  storageUnavailable:
    'Хранилище браузера недоступно. Ключи по-прежнему можно использовать в памяти, где это разрешено.',
  savedRemembered:
    'Сохранено в этом браузере. Ничего не отправляется, пока вы не нажмёте «Отправить» или «Проверить подключение».',
  savedSession:
    'Готово. Ключ хранится, пока эта страница не будет закрыта или перезагружена. Ничего не отправляется, пока вы не нажмёте «Отправить» или «Проверить подключение».',
  sessionNotStored:
    'Готово для этого сеанса. Новый ключ не сохранён, но ранее сохранённый ключ может остаться в хранилище браузера и вернуться после перезагрузки. Чтобы удалить его, очистите данные этого сайта в настройках браузера.',
  saveFailed: 'Не удалось сохранить настройки.',
  forgotten: 'Ключ удалён.',
  forgetPartial:
    'Ключ отключён для этой страницы, но ранее сохранённый ключ может остаться в хранилище браузера. Чтобы удалить его, очистите данные этого сайта в настройках браузера.',
  forgetFailed:
    'Не удалось очистить хранилище браузера. Очистите данные этого сайта в настройках браузера.',
  help_anthropic:
    'Запросы уходят прямо на api.anthropic.com. Ваш ключ и отправляемый текст попадают только туда.',
  help_openai:
    'Запросы уходят прямо на api.openai.com. Ключ остаётся в этом браузере, где другие скрипты и расширения на этом сайте могут его прочитать, поэтому используйте ключ, который можно отозвать.',
  help_gemini:
    'Запросы уходят прямо на generativelanguage.googleapis.com. Ключ передаётся в заголовке, а не в адресе.',
  help_custom:
    'Для любого сервиса, который работает как чат-API OpenAI. Введите его базовый URL, который обычно заканчивается на /v1. Сервис должен принимать запросы от веб-страниц; если не принимает, «Проверить подключение» сообщит об этом. Обычный http:// работает только для localhost.',
  error_provider: 'Выберите поддерживаемого поставщика ИИ.',
  error_key: 'Введите свой API-ключ.',
  error_model: 'Введите ID модели вашего поставщика.',
  error_modelSpaces: 'ID модели не может содержать пробелы.',
  error_baseUrl: 'Введите полный базовый URL сервиса, например https://api.example.com/v1.',
  error_ipv6:
    'Для локальных HTTP-адресов используйте http://localhost или http://127.0.0.1. HTTP через IPv6 блокируется политикой безопасности браузера.',
  error_https: 'Свои конечные точки должны использовать HTTPS (или HTTP на localhost).',
  error_endpointParts:
    'Конечная точка не может содержать учётные данные, параметры запроса или фрагмент.',
  instructionsTitle: 'Инструкции',
  instructionsNote:
    'Постоянные инструкции, которым ИИ следует в одном редакторе, например форматы чисел или правила бренда. Они хранятся в этом браузере и отправляются с каждым запросом из этого редактора.',
  instructionsEditor: 'Редактор',
  instructionsText: 'Инструкции для этого редактора',
  instructionsPlaceholder: 'Например: используйте даты ISO и два знака после запятой.',
  saveInstructions: 'Сохранить инструкции',
  instructionsSaved: 'Сохранено в этом браузере.',
  instructionsFailed: 'Не удалось сохранить инструкции.',
  editor_docs: 'Документы',
  editor_sheets: 'Таблицы',
  editor_slides: 'Презентации',
  editor_pdf: 'PDF',
  editor_design: 'Дизайны, сайты и приложения',
  editor_code: 'Код и текст',
  editor_music: 'Музыка',
  editor_svg: 'SVG',
  editor_scene3d: '3D',
  rememberDesktop: 'Запомнить мои ключи в системной связке ключей',
  rememberNoteDesktop:
    'Не отмечено: только в памяти, ключ стирается при закрытии GladOffice или перезагрузке этого окна. Отмечено: хранится в системной связке ключей (Keychain в macOS, Диспетчер учётных данных в Windows, Secret Service в Linux), пока вы его не забудете. Никогда не используйте общий ключ.',
  storageUnavailableDesktop:
    'Системная связка ключей недоступна. Ключи по-прежнему можно использовать в памяти.',
  savedRememberedDesktop:
    'Сохранено в системной связке ключей. Ничего не отправляется, пока вы не нажмёте «Отправить» или «Проверить подключение».',
  sessionNotStoredDesktop:
    'Готово для этого сеанса. Новый ключ не сохранён, но ранее сохранённый ключ может остаться в системной связке ключей и вернуться после перезапуска. Чтобы удалить его, удалите запись GladOffice в приложении связки ключей.',
  forgetPartialDesktop:
    'Ключ отключён в этом окне, но ранее сохранённый ключ может остаться в системной связке ключей. Чтобы удалить его, удалите запись GladOffice в приложении связки ключей.',
  forgetFailedDesktop:
    'Не удалось очистить системную связку ключей. Удалите запись GladOffice в приложении связки ключей.',
  help_customDesktop:
    'Для любого сервиса, который работает как чат-API OpenAI. Введите его базовый URL, который обычно заканчивается на /v1. Обычный http:// работает только для localhost.',
  instructionsNoteApp:
    'Постоянные инструкции, которым ИИ следует в одном редакторе, например форматы чисел или правила бренда. Они хранятся в GladOffice на этом устройстве и отправляются с каждым запросом из этого редактора.',
  instructionsSavedApp: 'Сохранено на этом устройстве.',
  rememberMobile: 'Запомнить мои ключи на этом устройстве',
  rememberNoteMobile:
    'Не отмечено: только в памяти, ключ стирается при закрытии GladOffice. Отмечено: хранится в защищённом хранилище этого устройства (Android Keystore или iOS Keychain), пока вы его не забудете. Никогда не используйте общий ключ.',
  storageUnavailableMobile:
    'Защищённое хранилище на этом устройстве недоступно. Ключи по-прежнему можно использовать в памяти.',
  savedRememberedMobile:
    'Сохранено в защищённом хранилище этого устройства. Ничего не отправляется, пока вы не нажмёте «Отправить» или «Проверить подключение».',
  sessionNotStoredMobile:
    'Готово для этого сеанса. Новый ключ не сохранён, но ранее сохранённый ключ может остаться на этом устройстве и вернуться после перезапуска. Чтобы удалить его, очистите хранилище GladOffice в настройках устройства.',
  forgetPartialMobile:
    'Ключ пока отключён, но ранее сохранённый ключ может остаться на этом устройстве. Чтобы удалить его, очистите хранилище GladOffice в настройках устройства.',
  forgetFailedMobile:
    'Не удалось очистить защищённое хранилище на этом устройстве. Очистите хранилище GladOffice в настройках устройства.',
  help_customMobile:
    'Для любого сервиса, который работает как чат-API OpenAI. Введите его базовый URL, который обычно заканчивается на /v1. Обычный http:// работает только для localhost.',
  // Presets, thinking and Test connection (docs/spec/ai.md, Settings).
  help_deepseek:
    'Запросы уходят прямо на api.deepseek.com. Создайте ключ на platform.deepseek.com. deepseek-flash умеет читать изображения, поэтому может смотреть на отрисованные страницы; deepseek-v4-pro читает только текст.',
  help_openrouter:
    'Запросы уходят прямо на openrouter.ai, а он передаёт их выбранной вами модели. Создайте ключ на openrouter.ai; «Проверить подключение» показывает список ID его моделей.',
  thinkingMode: 'Размышление',
  thinkingAuto: 'Авто (по редактору)',
  thinkingOn: 'Всегда включено',
  thinkingOff: 'Всегда выключено',
  thinkingModeNote:
    'Размышление замедляет ответ, но снижает число ошибок. В режиме «Авто» модель размышляет в документах, таблицах, PDF и коде, где важна точность, и отвечает быстрее в дизайнах, сайтах, приложениях, презентациях и музыке.',
  pictures: 'Эта модель умеет читать изображения',
  picturesNote:
    'Включите, если модель принимает изображения (отрисованные страницы, прикреплённые изображения, пометки). «Проверить подключение» включает её сама, если так сообщает поставщик.',
  modelReadsPictures: 'читает изображения',
  modelTextOnly: 'только текст',
  testConnection: 'Проверить подключение',
  testing: 'Проверка подключения…',
  testOk: 'Подключено. Ключ работает, модель «{model}» доступна.',
  testPictures: 'Она умеет читать изображения, поэтому может смотреть на отрисованные страницы.',
  testNoPictures:
    'Она не умеет читать изображения, поэтому не может смотреть на отрисованные страницы.',
  testModelMissing:
    'Подключение установлено, ключ работает, но у этого поставщика нет модели «{model}». Выберите один из его ID моделей.',
  // What went wrong with a provider request (docs/spec/ai.md, Provider problems).
  problem_key:
    'Поставщик отклонил API-ключ. Проверьте, что ключ скопирован целиком и всё ещё действует.',
  problem_rateLimit:
    'Достигнут лимит запросов или квота поставщика. Подождите немного или проверьте у поставщика тариф и баланс.',
  problem_notFound:
    'По этому адресу ничего не найдено. Проверьте базовый URL: он обычно заканчивается на /v1, без /chat/completions.',
  problem_model: 'Поставщик не знает этот ID модели. Проверьте ID модели в настройках ИИ.',
  problem_tooLarge:
    'Запрос слишком велик для модели. Начните новый диалог или прикрепите меньше файлов либо файлы меньшего размера.',
  problem_badRequest:
    'Поставщик отклонил запрос. Проверьте ID модели в настройках ИИ; некоторые модели не принимают изображения или инструменты.',
  problem_server: 'У поставщика возникла проблема на его стороне. Повторите попытку через минуту.',
  problem_unreachable:
    'Не удалось связаться с поставщиком. Проверьте подключение и адрес. Некоторые сервисы не принимают запросы от веб-страниц.',
  problem_unreachableDesktop:
    'Не удалось связаться с поставщиком. Проверьте подключение и адрес в настройках ИИ.',
  problem_connectionLost:
    'Соединение с поставщиком прервалось до окончания ответа. Повторите попытку.',
  problem_invalidResponse:
    'Поставщик прислал ответ, который GladOffice не смог прочитать. Повторите попытку; если это повторяется, попробуйте другую модель.',
  localAgent: 'Локальный агент (ACP)',
  help_acp:
    'Установите на этом компьютере ИИ-агента для программирования и войдите в аккаунт у его поставщика. Запросы оплачиваются по вашей подписке на агента. GladOffice запускает его только при нажатии кнопки «Отправить».',
  acpAgent: 'Агент',
  acpCustomAgent: 'Свой агент',
  acpCommand: 'Команда',
  acpTermsNote: 'При использовании агента здесь действуют условия его поставщика.',
  acpChecking: 'Поиск агента…',
  acpFound: 'Найдено: {path}',
  acpNotFound: 'Агент не найден на этом компьютере. Установите его:',
  acpLogin: 'Затем войдите в аккаунт:',
  acpNeedsExtension: 'Нужны расширение GladOffice для браузера и коннектор.',
  acpConnectorLink: 'Получить расширение и коннектор',
  acpSetup: 'Затем настройте коннектор:',
  acpNeedsConnector: 'Нужен коннектор GladOffice. Настройте его:',
  copyCommand: 'Копировать',
  commandCopied: 'Скопировано',
  error_agent: 'Выберите локального агента.',
  acpProblem_noHost:
    'Для локальных агентов нужны либо расширение GladOffice для браузера и коннектор, либо приложение для компьютера. Откройте настройки ИИ.',
  acpProblem_notFound:
    'Команда запуска агента не найдена на этом компьютере. Откройте настройки ИИ.',
  acpProblem_noConnector:
    'Агент не может подключиться к GladOffice, потому что коннектор не настроен. Откройте настройки ИИ.',
  acpProblem_start: 'Агент не запустился или не ответил.',
  acpProblem_login:
    'Для работы агента нужно войти в аккаунт. Войдите через терминал и повторите попытку:',
  acpProblem_exited: 'Агент неожиданно завершил работу. Повторите попытку.',
  acpProblem_refused: 'Агент отклонил запрос.',
  acpProblem_protocol: 'Агент прислал ответ, который GladOffice не смог прочитать.',
  acpProblem_off:
    'Local agents are off, or this agent is not ticked. Turn it on in the GladOffice extension settings.',
  acpProblem_offDesktop:
    'Local agents are off, or this agent is not ticked. Turn it on in AI settings, under Local agents on this computer.',
  acpOff: 'Turn this on in the GladOffice extension settings.',
  acpOffDesktop: 'Turn this on below, under Local agents on this computer.',
  acpNoneTicked: 'Tick an agent in the GladOffice extension settings.',
  acpNoneTickedDesktop: 'Tick an agent below.',
  acpOpenSettings: 'Open extension settings',
  acpLocalTitle: 'Local agents on this computer',
  acpSwitch: 'Let GladOffice use local AI agents',
  acpNoticeLead:
    'When this is on, GladOffice pages can start the AI agents you tick below on this computer, and those agents use your account and subscription to edit your documents.',
  acpNoticeTrust:
    'You must trust gladoffice.com: code running on that site can start the agents you tick and answer their permission requests for you.',
  acpNoticeTerms:
    'Before using an agent, check that its provider’s terms allow your subscription to be used this way (by a third-party app). Some forbid it — for example Anthropic’s Claude subscriptions cannot be used here.',
  acpNoticeResponsible:
    'You are responsible for the consequences of breaking a provider’s terms (for example a limited or closed account).',
  acpNoticeTurnOff: 'Turn this off when you don’t need it.',
  acpUnderstand: 'I understand',
  acpAllowed: 'Agents GladOffice may start',
  acpSaveFailed: 'The setting could not be saved.',
  acpSaved: 'Saved.',
  acpSaveCancelled: 'Cancelled; nothing was changed.',
} satisfies AiPanelStrings
