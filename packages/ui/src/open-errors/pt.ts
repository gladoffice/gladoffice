// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  needsPassword:
    'Este arquivo está protegido por senha. Primeiro salve-o sem senha no Office e depois abra-o aqui.',
  converterOffline:
    'Este formato precisa do conversor de documentos, que ainda não está neste dispositivo. Conecte-se uma vez à internet para baixá-lo e tente novamente.',
  encryptionUnsupported:
    'Este arquivo usa uma criptografia que o GladOffice não consegue abrir. Primeiro salve-o sem senha no Office.',
  encryptedDamaged: 'Este arquivo protegido por senha está danificado.',
  savedWithoutPassword:
    'O arquivo {format} foi salvo sem senha: somente arquivos do Word, Excel e PowerPoint podem mantê-la.',
} satisfies Record<keyof typeof en, string>
