// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  needsPassword:
    'Questo file è protetto da password. Prima salvalo senza password in Office, poi aprilo qui.',
  converterOffline:
    'Questo formato richiede il convertitore di documenti, che non è ancora su questo dispositivo. Connettiti a Internet una volta per scaricarlo, poi riprova.',
  encryptionUnsupported:
    'Questo file usa una crittografia che GladOffice non può aprire. Prima salvalo senza password in Office.',
  encryptedDamaged: 'Questo file protetto da password è danneggiato.',
  savedWithoutPassword:
    'Il file {format} è stato salvato senza password: solo i file Word, Excel e PowerPoint possono mantenerla.',
  textInPdfPicture:
    'La ricerca e la copia non trovano questo testo nel PDF, perché fa parte dell’immagine della pagina: {texts}',
} satisfies Record<keyof typeof en, string>
