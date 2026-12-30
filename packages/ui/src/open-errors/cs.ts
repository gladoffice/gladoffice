// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  needsPassword:
    'Tento soubor je chráněný heslem. Nejdřív ho v Office uložte bez hesla a potom ho otevřete tady.',
  converterOffline:
    'Tento formát potřebuje převodník dokumentů, který v tomto zařízení zatím není. Jednou se připojte k internetu, aby se stáhl, a zkuste to znovu.',
  encryptionUnsupported:
    'Tento soubor používá šifrování, které GladOffice neumí otevřít. Nejdřív ho v Office uložte bez hesla.',
  encryptedDamaged: 'Tento soubor chráněný heslem je poškozený.',
  savedWithoutPassword:
    'Soubor {format} byl uložen bez hesla: heslo si mohou zachovat jen soubory aplikací Word, Excel a PowerPoint.',
  textInPdfPicture:
    'Hledání a kopírování tento text v PDF nenajde, protože je součástí obrázku stránky: {texts}',
} satisfies Record<keyof typeof en, string>
