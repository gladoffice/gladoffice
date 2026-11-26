// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  unreadable: 'Не удалось прочитать формулу. Проверьте код LaTeX.',
  unknownCommand: 'Неизвестная команда «{name}» в позиции {n}.',
  unknownEnvironment: 'Неизвестное окружение «{name}» в позиции {n}.',
  missingClose: 'Для «{name}» в позиции {n} нет закрывающего символа.',
  unmatchedClose: 'Для «{name}» в позиции {n} нет соответствующего открывающего символа.',
  missingArgument: 'Для «{name}» в позиции {n} нужен аргумент.',
  missingEnd: 'Окружение «{name}» в позиции {n} не завершено.',
  badDelimiter: '«{name}» в позиции {n} нельзя использовать как скобку.',
  unexpected: 'Неожиданное «{name}» в позиции {n}.',
} satisfies Record<keyof typeof en, string>
