// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  unreadable: 'Não foi possível ler esta fórmula. Verifique o código LaTeX.',
  unknownCommand: 'Comando desconhecido “{name}” no caractere {n}.',
  unknownEnvironment: 'Ambiente desconhecido “{name}” no caractere {n}.',
  missingClose: 'Não há fechamento para “{name}” no caractere {n}.',
  unmatchedClose: 'Não há abertura correspondente a “{name}” no caractere {n}.',
  missingArgument: '“{name}” no caractere {n} precisa de um argumento.',
  missingEnd: 'O ambiente “{name}” no caractere {n} não foi encerrado.',
  badDelimiter: '“{name}” no caractere {n} não pode ser usado como delimitador.',
  unexpected: '“{name}” inesperado no caractere {n}.',
} satisfies Record<keyof typeof en, string>
