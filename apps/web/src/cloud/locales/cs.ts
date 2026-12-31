// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  cloudGoOnAsk: 'Google Drive se otevře v samostatném okně.',
  cloudGoOn: 'Pokračovat',
  cloudWaiting: 'Pokračujte v okně Google. Po dokončení se samo zavře.',
  cloudWaitingBrowser: 'Go on in your browser. When you are done there, come back here.',
  cloudOpenAgain: 'Znovu otevřít okno',
  cloudWindowDone: 'Hotovo. Toto okno můžete zavřít.',
  cloudSaveWhere: 'Kam v Google Drive chcete soubor uložit?',
  cloudMyDrive: 'Můj disk',
  cloudChooseFolder: 'Vybrat složku…',
  cloudChanged:
    'Soubor „{name}“ se v Google Drive od otevření v GladOffice změnil. Chcete ho nahradit svou verzí, nebo svou verzi uložit jako kopii?',
  cloudSaveCopy: 'Uložit jako kopii',
  cloudKept: 'Vaše změny zůstávají v tomto zařízení.',
  cloudError_offline: 'Google Drive není dostupný. Zkontrolujte připojení.',
  'cloudError_signed-out': 'Google Drive odmítl přihlášení.',
  cloudError_gone: 'Soubor už v Google Drive není nebo ho nelze otevřít pomocí tohoto účtu Google.',
  cloudError_denied: 'Google Drive tuto akci u daného souboru nebo složky nepovoluje.',
  cloudError_busy: 'Google Drive je zaneprázdněný. Zkuste to znovu za pár minut.',
  cloudError_full: 'V tomto úložišti Google Drive došlo místo.',
  'cloudError_google-format':
    'Toto je dokument Google. Stáhněte ho z Google Drive ve formátu Office a pak stažený soubor otevřete.',
  'cloudError_too-large': 'V tomto prohlížeči nelze do Google Drive uložit soubory větší než 5 MB.',
  cloudError_unconfirmed: 'Google Drive nepotvrdil přijetí celého souboru.',
  cloudError_failed: 'Google Drive vrátil chybu.',
} satisfies Record<keyof typeof en, string>
