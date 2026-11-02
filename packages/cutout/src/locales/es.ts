// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Quitar fondo',
  method: 'Método',
  oneClick: 'Quitar con un clic',
  byColor: 'Por color',
  original: 'Original',
  result: 'Resultado',
  firstUse: 'Descarga única de unos {size}',
  downloading: 'Descargando… {percent}%',
  finding: 'Detectando el sujeto…',
  failed: '«Quitar con un clic» no funciona en este dispositivo. Prueba «Por color».',
  cannotChange: 'Esta imagen no se puede cambiar aquí.',
  colorToRemove: 'Color que se quitará',
  clickColor: 'Haz clic en el color que quieres quitar',
  tolerance: 'Tolerancia',
  fromEdges: 'Solo donde toca los bordes',
  apply: 'Aplicar',
  cancel: 'Cancelar',
  close: 'Cerrar',
} satisfies Record<keyof typeof en, string>
