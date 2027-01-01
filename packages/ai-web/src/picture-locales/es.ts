// SPDX-License-Identifier: Apache-2.0
import type { PictureStrings } from './en'

export default {
  title: 'Generar una imagen',
  fillTitle: 'Relleno generativo',
  prompt: 'Describe la imagen',
  fillPrompt: 'Describe qué poner en la selección',
  shape: 'Forma',
  fromFrame: 'La forma del marco',
  landscape: 'Horizontal',
  square: 'Cuadrada',
  portrait: 'Vertical',
  model: 'ID del modelo',
  cost: 'Generar envía la descripción a {provider}, tu propio proveedor de IA, que te cobra la imagen.',
  fillCost:
    'Generar envía la descripción y la parte de la imagen que rodea la selección a {provider}, tu propio proveedor de IA, que te cobra la imagen.',
  generate: 'Generar',
  cancel: 'Cancelar',
  close: 'Cerrar',
  started: 'Generating the picture…',
  working: 'Generando la imagen… {seconds} s. {provider} puede cobrarte aunque canceles.',
  refused:
    '{provider} ha rechazado esta descripción por sus normas de contenido. Cámbiala e inténtalo de nuevo.',
  noPicture:
    '{provider} no ha enviado ninguna imagen. Puede que haya rechazado la descripción: cámbiala e inténtalo de nuevo.',
  changed:
    'Los ajustes de IA han cambiado, así que no se ha enviado nada. Cierra esta ventana e inténtalo de nuevo.',
  change: 'Cambiar la imagen que hay',
  changePrompt: 'Describe qué cambiar',
  changeCost:
    'Generar envía la descripción y la imagen que hay, recortada como está pero sin sus filtros ni su forma, a {provider}, tu propio proveedor de IA, que te cobra la imagen.',
  count: 'Imágenes para elegir',
  each: '{provider} te cobra cada imagen.',
  choose:
    'Elige la imagen que quieres usar. Las demás no se conservan, y Cancelar las descarta todas.',
  option: 'Imagen {number}',
  unreadable: 'No se ha podido leer esta imagen, así que no se ha enviado nada.',
} satisfies PictureStrings
