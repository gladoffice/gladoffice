// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notice: 'Este formato não pode ser aberto; exibido em hexadecimal',
  size: 'Tamanho: {size}',
  type: 'Tipo: {type}',
  unknown: 'Desconhecido',
  dump: 'Despejo hexadecimal',
} satisfies Record<keyof typeof en, string>
