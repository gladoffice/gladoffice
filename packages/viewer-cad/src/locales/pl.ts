// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  drawing: 'Rysunek',
  fit: 'Dopasuj',
  zoomIn: 'Powiększ',
  zoomOut: 'Pomniejsz',
  layers: 'Warstwy',
  lightGround: 'Jasne tło',
  darkGround: 'Ciemne tło',
  errorTooLarge: 'Ten rysunek jest zbyt duży, aby go wyświetlić',
  errorUnreadable: 'Ten plik nie jest rysunkiem DXF, który GladOffice może odczytać',
  saveFailed: 'Nie udało się zapisać tego rysunku w tym formacie',
  pdfTextLeftOut:
    'Część tekstu zawiera znaki, których czcionka PDF nie może zapisać, i została pominięta',
} satisfies Record<keyof typeof en, string>
