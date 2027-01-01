// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  signInWith: 'Přihlásit se přes {service}',
  useToken: 'Použít místo toho přístupový token',
  signedInAs: 'Přihlášeno jako {name}',
  signedIn: 'Přihlášeno',
  signOut: 'Odhlásit se',
  enterCode: 'Zadejte tento kód na GitHubu:',
  copy: 'Kopírovat',
  copied: 'Zkopírováno',
  openService: 'Otevřít {service}',
  waiting: 'Čeká se na {service}…',
  cancel: 'Zrušit',
  goBack: 'Vraťte se do GladOffice. Tuto stránku můžete zavřít.',
  session: 'Systémová klíčenka není dostupná: přihlášení se uchová, dokud GladOffice nezavřete.',
  failedDenied: 'Přihlášení bylo odmítnuto.',
  failedExpired: 'Čas pro přihlášení vypršel. Zkuste to znovu.',
  failedPort:
    'Přihlášení blokuje jiný program v tomto počítači. Zavřete ho, nebo použijte přístupový token.',
  failedOffline: 'Nelze se spojit se službou {service}. Zkontrolujte připojení.',
  failedBusy: 'Služba {service} je vytížená. Zkuste to později.',
  failed: 'Přihlášení se nezdařilo: {error}',
  signedOut: 'Vaše přihlášení skončilo. Přihlaste se znovu.',
  repository: 'Repozitář',
  chooseRepository: 'Vyberte repozitář',
  loading: 'Načítání…',
  createRepository: 'Vytvořit repozitář',
  allowRepository: 'Povolit GladOffice používat repozitář',
  noRepository:
    'GladOffice zatím nesmí používat žádný repozitář. Vyberte ho na GitHubu, nebo ho nejprve vytvořte.',
  repositoryRefused:
    'GladOffice nesmí do tohoto repozitáře zapisovat. Vyberte ho pomocí „Povolit GladOffice používat repozitář“.',
  account: 'Účet',
  chooseAccount: 'Vyberte účet',
  accountRefused: 'Cloudflare to nepovolil. Odhlaste se a přihlaste se ke správnému účtu.',
  tokenPage: 'Otevřít stránku tokenů na GitHubu',
  tokenRepository: 'Vyberte tam repozitář a vytvořte token.',
  tokenPaste: 'Vložte token sem.',
  importSteps: 'Vyberte tam GitHub a {repository} a stiskněte Save and Deploy.',
} satisfies Record<keyof typeof en, string>
