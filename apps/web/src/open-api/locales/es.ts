// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  openIdle:
    'Esta página abre archivos que otros sitios web envían a GladOffice. Ningún sitio está enviando uno ahora.',
  openHome: 'Ir a GladOffice',
  openWaiting: 'Esperando el archivo de {site}…',
  openAsk: '{site} quiere abrir {name} en GladOffice',
  openAskMore:
    'El archivo se abre en este dispositivo. Cuando lo guardes en GladOffice, el archivo editado volverá a {site}.',
  openOpen: 'Abrir',
  openCancel: 'Cancelar',
  openDone: 'Listo. Puedes cerrar esta pestaña.',
  openKeep: 'Mantén abierta esta pestaña mientras editas',
  openKeepMore:
    '{name} se ha abierto en una pestaña nueva. Cuando lo guardes allí, volverá a {site} a través de esta pestaña.',
  openAgain: 'Abrir de nuevo',
  openDownloadAsk: '¿Descargar {name} de {site} y abrirlo en GladOffice?',
  openDownloadMore: '{site} ve que descargas el archivo. Tus cambios no se le devuelven.',
  openDownload: 'Descargar',
  openLoading: 'Descargando {name} de {site}…',
  openReady: '{name} se ha descargado',
  openKeepHere: '{name} se ha abierto en una pestaña nueva. Puedes cerrar esta.',
  openFailed:
    'No se ha podido descargar {name}. Puede que ya no exista o que {site} no permita que otros sitios web lo lean.',
  openTryAgain: 'Reintentar',
  sentGone: 'El archivo ya no está ahí. Ábrelo de nuevo desde el sitio web.',
  sentSavesBack: 'Al guardar {name}, se devuelve a {site}.',
  send_closed:
    'La pestaña que vincula este archivo con {site} está cerrada, así que no se puede devolver. Tus cambios se conservan en este dispositivo.',
  send_refused: '{site} no ha aceptado el archivo. Tus cambios se conservan en este dispositivo.',
  send_silent:
    '{site} no ha confirmado que tenga el archivo. Tus cambios se conservan en este dispositivo.',
} satisfies Record<keyof typeof en, string>
