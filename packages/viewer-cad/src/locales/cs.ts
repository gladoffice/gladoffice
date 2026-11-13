// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  drawing: 'Výkres',
  fit: 'Přizpůsobit',
  zoomIn: 'Přiblížit',
  zoomOut: 'Oddálit',
  layers: 'Vrstvy',
  lightGround: 'Světlé pozadí',
  darkGround: 'Tmavé pozadí',
  errorTooLarge: 'Tento výkres je příliš velký, než aby se dal zobrazit',
  errorUnreadable: 'Tento soubor není výkres DXF, který GladOffice umí přečíst',
  saveFailed: 'Tento výkres se nepodařilo uložit v tomto formátu',
  pdfTextLeftOut: 'Část textu používá znaky, které písmo PDF nedokáže zapsat, a byla vynechána',
} satisfies Record<keyof typeof en, string>
