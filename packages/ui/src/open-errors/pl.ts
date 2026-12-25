// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  needsPassword:
    'Ten plik jest chroniony hasłem. Najpierw zapisz go bez hasła w pakiecie Office, a potem otwórz tutaj.',
  converterOffline:
    'Ten format wymaga konwertera dokumentów, którego nie ma jeszcze na tym urządzeniu. Połącz się raz z internetem, aby go pobrać, i spróbuj ponownie.',
  encryptionUnsupported:
    'Ten plik używa szyfrowania, którego GladOffice nie potrafi otworzyć. Najpierw zapisz go bez hasła w pakiecie Office.',
  encryptedDamaged: 'Ten plik chroniony hasłem jest uszkodzony.',
  savedWithoutPassword:
    'Plik {format} zapisano bez hasła: hasło mogą zachować tylko pliki programów Word, Excel i PowerPoint.',
  textInPdfPicture:
    'Wyszukiwanie i kopiowanie nie znajdują tego tekstu w pliku PDF, ponieważ jest on częścią obrazu strony: {texts}',
} satisfies Record<keyof typeof en, string>
