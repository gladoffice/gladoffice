// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  unreadable: 'No se puede leer esta fórmula. Revisa el código LaTeX.',
  unknownCommand: 'Comando desconocido «{name}» en el carácter {n}.',
  unknownEnvironment: 'Entorno desconocido «{name}» en el carácter {n}.',
  missingClose: 'A «{name}» en el carácter {n} le falta el cierre.',
  unmatchedClose: '«{name}» en el carácter {n} no tiene una apertura correspondiente.',
  missingArgument: 'A «{name}» en el carácter {n} le falta un argumento.',
  missingEnd: 'El entorno «{name}» en el carácter {n} no se ha cerrado.',
  badDelimiter: '«{name}» en el carácter {n} no se puede usar como delimitador.',
  unexpected: 'No se esperaba «{name}» en el carácter {n}.',
} satisfies Record<keyof typeof en, string>
