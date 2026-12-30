// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  needsPassword:
    'Этот файл защищён паролем. Сначала сохраните его без пароля в Office, а затем откройте здесь.',
  converterOffline:
    'Для этого формата нужен конвертер документов, которого пока нет на этом устройстве. Один раз подключитесь к интернету, чтобы скачать его, и повторите попытку.',
  encryptionUnsupported:
    'В этом файле используется шифрование, которое GladOffice не может открыть. Сначала сохраните его без пароля в Office.',
  encryptedDamaged: 'Этот защищённый паролем файл повреждён.',
  savedWithoutPassword:
    'Файл {format} сохранён без пароля: сохранить пароль могут только файлы Word, Excel и PowerPoint.',
  textInPdfPicture:
    'Поиск и копирование не находят этот текст в PDF, так как он является частью изображения страницы: {texts}',
} satisfies Record<keyof typeof en, string>
