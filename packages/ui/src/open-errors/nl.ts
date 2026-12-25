// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  needsPassword:
    'Dit bestand is beveiligd met een wachtwoord. Sla het eerst in Office zonder wachtwoord op en open het daarna hier.',
  converterOffline:
    'Voor deze indeling is de documentconverter nodig, die nog niet op dit apparaat staat. Maak één keer verbinding met internet om hem te downloaden en probeer het dan opnieuw.',
  encryptionUnsupported:
    'Dit bestand gebruikt een versleuteling die GladOffice niet kan openen. Sla het eerst in Office zonder wachtwoord op.',
  encryptedDamaged: 'Dit met een wachtwoord beveiligde bestand is beschadigd.',
  savedWithoutPassword:
    'Het {format}-bestand is zonder wachtwoord opgeslagen: alleen Word-, Excel- en PowerPoint-bestanden kunnen er een behouden.',
  textInPdfPicture:
    'Zoeken en kopiëren vinden deze tekst niet in de PDF, omdat die deel uitmaakt van de pagina-afbeelding: {texts}',
} satisfies Record<keyof typeof en, string>
