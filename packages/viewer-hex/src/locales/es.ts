// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notice: 'Este formato no se puede abrir; se muestra en hexadecimal',
  size: 'Tamaño: {size}',
  type: 'Tipo: {type}',
  unknown: 'Desconocido',
  dump: 'Volcado hexadecimal',
} satisfies Record<keyof typeof en, string>
