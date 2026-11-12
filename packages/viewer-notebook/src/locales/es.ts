// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notebook: 'Cuaderno',
  emptyNotebook: 'Este cuaderno no tiene celdas',
  htmlOutput: 'Salida HTML',
  notNotebook: 'Este archivo no es un cuaderno de Jupyter legible',
} satisfies Record<keyof typeof en, string>
