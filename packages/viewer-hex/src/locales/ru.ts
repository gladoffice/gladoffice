// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notice: 'Этот формат нельзя открыть; показан в виде hex',
  size: 'Размер: {size}',
  type: 'Тип: {type}',
  unknown: 'Неизвестно',
  dump: 'Шестнадцатеричный дамп',
} satisfies Record<keyof typeof en, string>
