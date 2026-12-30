// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  needsPassword:
    'Este archivo está protegido con contraseña. Primero guárdalo sin contraseña en Office y luego ábrelo aquí.',
  converterOffline:
    'Este formato necesita el convertidor de documentos, que aún no está en este dispositivo. Conéctate a internet una vez para descargarlo y vuelve a intentarlo.',
  encryptionUnsupported:
    'Este archivo usa un cifrado que GladOffice no puede abrir. Primero guárdalo sin contraseña en Office.',
  encryptedDamaged: 'Este archivo protegido con contraseña está dañado.',
  savedWithoutPassword:
    'El archivo {format} se guardó sin contraseña: solo los archivos de Word, Excel y PowerPoint pueden conservarla.',
  textInPdfPicture:
    'La búsqueda y la copia no encuentran este texto en el PDF, ya que forma parte de la imagen de la página: {texts}',
} satisfies Record<keyof typeof en, string>
