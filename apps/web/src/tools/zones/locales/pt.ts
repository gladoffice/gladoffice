// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  date: 'Data',
  chooseDate: 'Escolha uma data',
  previousMonth: 'Mês anterior',
  nextMonth: 'Próximo mês',
  time: 'Hora em {city}',
  now: 'Agora',
  copy: 'Copiar os horários deste momento em todas as cidades',
  add: 'Adicionar cidade, país ou região',
  nothingFound:
    'Nenhuma cidade encontrada. Tente uma cidade maior nas proximidades ou pesquise pelo país ou região.',
  yourTime: 'Seu horário',
  remove: 'Remover {city}',
  workingHours: 'Horário de trabalho: das {from} às {to}',
  everyone: 'Horário de trabalho em comum',
  nobody: 'Nenhum horário de trabalho coincide em todas as cidades.',
  forward: 'Em {date}, os relógios adiantam {time}',
  back: 'Em {date}, os relógios atrasam {time}',
} satisfies Record<keyof typeof en, string>
