// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  cloudGoOnAsk: 'Google Drive se abre en una ventana aparte.',
  cloudGoOn: 'Continuar',
  cloudWaiting: 'Continúa en la ventana de Google. Se cerrará sola cuando termines.',
  cloudWaitingBrowser: 'Go on in your browser. When you are done there, come back here.',
  cloudOpenAgain: 'Volver a abrir la ventana',
  cloudWindowDone: 'Listo. Puedes cerrar esta ventana.',
  cloudSaveWhere: '¿En qué lugar de Google Drive quieres guardarlo?',
  cloudMyDrive: 'Mi unidad',
  cloudChooseFolder: 'Elegir una carpeta…',
  cloudChanged:
    '{name} ha cambiado en Google Drive desde que se abrió aquí. ¿Quieres reemplazarlo por tu versión o guardar una copia?',
  cloudSaveCopy: 'Guardar como copia',
  cloudKept: 'Tus cambios se conservan en este dispositivo.',
  cloudError_offline: 'No se puede acceder a Google Drive. Comprueba la conexión.',
  'cloudError_signed-out': 'Google Drive no aceptó el inicio de sesión.',
  cloudError_gone:
    'El archivo ya no está en Google Drive o esta cuenta de Google no puede abrirlo.',
  cloudError_denied: 'Google Drive no permite esta acción en el archivo o la carpeta.',
  cloudError_busy: 'Google Drive está ocupado. Vuelve a intentarlo en unos minutos.',
  cloudError_full: 'No queda espacio en esta unidad de Google Drive.',
  'cloudError_google-format':
    'Este documento es de Google. Descárgalo de Google Drive como archivo de Office y luego ábrelo.',
  'cloudError_too-large':
    'En este navegador no se pueden guardar archivos de más de 5 MB en Google Drive.',
  cloudError_unconfirmed: 'Google Drive no confirmó que hubiera recibido el archivo completo.',
  cloudError_failed: 'Google Drive devolvió un error.',
} satisfies Record<keyof typeof en, string>
