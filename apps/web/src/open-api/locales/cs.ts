// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  openIdle:
    'Tato stránka otevírá soubory, které jiné weby posílají do GladOffice. Právě žádný web nic neposílá.',
  openHome: 'Přejít do GladOffice',
  openWaiting: 'Čekání na soubor z webu {site}…',
  openAsk: 'Web {site} chce otevřít soubor {name} v GladOffice',
  openAskMore:
    'Soubor se otevře na tomto zařízení. Když ho v GladOffice uložíte, upravený soubor se odešle zpět na web {site}.',
  openOpen: 'Otevřít',
  openCancel: 'Zrušit',
  openDone: 'Hotovo. Tuto kartu můžete zavřít.',
  openKeep: 'Během úprav nechte tuto kartu otevřenou',
  openKeepMore:
    'Soubor {name} se otevřel na nové kartě. Když ho tam uložíte, odešle se přes tuto kartu zpět na web {site}.',
  openAgain: 'Otevřít znovu',
  openDownloadAsk: 'Stáhnout soubor {name} z webu {site} a otevřít ho v GladOffice?',
  openDownloadMore: 'Web {site} uvidí, že soubor stahujete. Vaše úpravy se na něj neodešlou.',
  openDownload: 'Stáhnout',
  openLoading: 'Stahování souboru {name} z webu {site}…',
  openReady: 'Soubor {name} je stažený',
  openKeepHere: 'Soubor {name} se otevřel na nové kartě. Tuto můžete zavřít.',
  openFailed:
    'Soubor {name} se nepodařilo stáhnout. Možná už neexistuje, nebo web {site} nedovoluje jiným webům ho číst.',
  openTryAgain: 'Zkusit znovu',
  sentGone: 'Soubor už tam není. Otevřete ho z webu znovu.',
  sentSavesBack: 'Uložením se soubor {name} odešle zpět na web {site}.',
  send_closed:
    'Karta propojující tento soubor s webem {site} je zavřená, takže ho nelze odeslat zpět. Vaše změny zůstávají na tomto zařízení.',
  send_refused: 'Web {site} soubor nepřijal. Vaše změny zůstávají na tomto zařízení.',
  send_silent: 'Web {site} nepotvrdil, že soubor má. Vaše změny zůstávají na tomto zařízení.',
} satisfies Record<keyof typeof en, string>
