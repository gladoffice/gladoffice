// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'Poskytovatel AI a nastavení místního klíče',
  byokTitle: 'Použijte vlastní klíč',
  byokNote:
    'GladOffice nemá žádný server AI, účet ani kredity. Vybraného poskytovatele kontaktuje jen kliknutí na Odeslat, což může znamenat poplatky za jeho API.',
  provider: 'Poskytovatel',
  customProvider: 'Vlastní (kompatibilní s OpenAI)',
  customBaseUrl: 'Základní URL vlastního API',
  modelId: 'ID modelu',
  modelPlaceholder: 'Použijte ID modelu od svého poskytovatele',
  apiKey: 'Klíč API',
  remember: 'Zapamatovat klíč v tomto prohlížeči',
  rememberNote:
    'Nezaškrtnuto: jen v paměti, smaže se při zavření nebo obnovení stránky. Zaškrtnuto: uložen nešifrovaně v tomto profilu prohlížeče, dokud nezvolíte Zapomenout klíč nebo nevymažete data webu. Skripty na tomto webu a rozšíření prohlížeče k němu mohou mít přístup. Nikdy nepoužívejte sdílený klíč.',
  useSettings: 'Použít toto nastavení',
  forgetKey: 'Zapomenout klíč',
  askTitle: 'Zeptat se AI',
  storageUnavailable:
    'Úložiště prohlížeče není k dispozici. Klíče lze tam, kde je to povoleno, stále používat v paměti.',
  savedRemembered: 'Uloženo v tomto prohlížeči. Neproběhl žádný síťový požadavek.',
  savedSession: 'Připraveno pro tuto relaci. Neproběhl žádný síťový požadavek.',
  sessionNotStored:
    'Připraveno pro tuto relaci. Nový klíč nebyl uložen, ale dříve uložený klíč může zůstat v úložišti prohlížeče a po obnovení se vrátit. Chcete-li ho odstranit, vymažte data tohoto webu v nastavení prohlížeče.',
  saveFailed: 'Nastavení se nepodařilo uložit.',
  forgotten: 'Klíč byl vymazán.',
  forgetPartial:
    'Klíč je pro tuto stránku vypnutý, ale dříve uložený klíč může zůstat v úložišti prohlížeče. Chcete-li ho odstranit, vymažte data tohoto webu v nastavení prohlížeče.',
  forgetFailed:
    'Úložiště prohlížeče se nepodařilo vymazat. Vymažte data tohoto webu v nastavení prohlížeče.',
  help_anthropic:
    'Přímé požadavky obsahují hlavičku direct-browser-access, kterou Anthropic vyžaduje. Váš klíč a vybraný text jdou jen na api.anthropic.com.',
  help_openai:
    'Přímé požadavky jdou na api.openai.com. OpenAI doporučuje uchovávat klíče na serveru; vlastní klíč v prohlížeči je viditelný pro skripty a rozšíření. Podpora CORS se může lišit podle koncového bodu nebo účtu.',
  help_gemini:
    'Přímé požadavky jdou na generativelanguage.googleapis.com, s klíčem v hlavičce, nikdy v URL. Google doporučuje uchovávat produkční klíče na serveru.',
  help_custom:
    'Používejte koncový bod, kterému důvěřujete. Musí podporovat POST /chat/completions a předběžné požadavky OPTIONS povolující váš původ, Content-Type a Authorization. GladOffice nemůže obejít CORS. HTTP je povoleno jen pro localhost nebo 127.0.0.1 a podléhá oprávněním prohlížeče pro místní síť.',
  error_provider: 'Vyberte podporovaného poskytovatele AI.',
  error_key: 'Zadejte svůj vlastní klíč API.',
  error_model: 'Zadejte ID modelu od svého poskytovatele.',
  error_modelSpaces: 'ID modelu nesmí obsahovat mezery.',
  error_baseUrl: 'Zadejte úplnou základní URL vlastního API.',
  error_ipv6:
    'Pro místní koncové body HTTP použijte http://localhost nebo http://127.0.0.1. HTTP přes IPv6 blokují bezpečnostní zásady prohlížeče.',
  error_https: 'Vlastní koncové body musí používat HTTPS (nebo HTTP na localhost).',
  error_endpointParts:
    'Koncový bod nesmí obsahovat přihlašovací údaje, parametry dotazu ani fragment.',
  decisionsTitle: 'Rozhodnutí',
  decisionsNote:
    'V některých krocích se místo psaní vybírá, například vhodné rozvržení. Tyto úlohy řeší váš chatový model, pokud nezvolíte Jev, model pro rozhodování, přes OpenRouter.',
  decisionsChatModel: 'Použít chatový model',
  decisionsJev: 'Jev přes OpenRouter',
  openRouterKey: 'Klíč API pro OpenRouter',
  help_jev:
    'Požadavky na rozhodnutí se pak posílají na openrouter.ai s tímto klíčem, jen když krok potřebuje rozhodnutí. Pro tento klíč platí výše uvedená volba zapamatování.',
  error_decisionsKey: 'Zadejte svůj klíč API OpenRouter pro Jev.',
  instructionsTitle: 'Pokyny',
  instructionsNote:
    'Trvalé pokyny, které AI dodržuje v jednom editoru, například formáty čísel nebo pravidla značky. Ukládají se v tomto prohlížeči a odesílají se s každým požadavkem z tohoto editoru.',
  instructionsEditor: 'Editor',
  instructionsText: 'Pokyny pro tento editor',
  instructionsPlaceholder: 'Například: používejte data ve formátu ISO a dvě desetinná místa.',
  saveInstructions: 'Uložit pokyny',
  instructionsSaved: 'Uloženo v tomto prohlížeči.',
  instructionsFailed: 'Pokyny se nepodařilo uložit.',
  editor_docs: 'Dokumenty',
  editor_sheets: 'Tabulky',
  editor_slides: 'Prezentace',
  editor_pdf: 'PDF',
  editor_design: 'Návrhy, weby a aplikace',
  editor_code: 'Kód a text',
  editor_music: 'Music',
  error_decisionsKeyRejected:
    'OpenRouter odmítl klíč pro rozhodování pomocí Jev. Zkontrolujte klíč v nastavení AI.',
  rememberDesktop: 'Zapamatovat klíče v systémové klíčence',
  rememberNoteDesktop:
    'Nezaškrtnuto: jen v paměti, smaže se při zavření GladOffice nebo obnovení tohoto okna. Zaškrtnuto: uložen v systémové klíčence (Keychain v macOS, Správce pověření ve Windows, Secret Service v Linuxu), dokud ho nezapomenete. Nikdy nepoužívejte sdílený klíč.',
  storageUnavailableDesktop:
    'Systémová klíčenka není k dispozici. Klíče lze stále používat v paměti.',
  savedRememberedDesktop: 'Uloženo v systémové klíčence. Neproběhl žádný síťový požadavek.',
  sessionNotStoredDesktop:
    'Připraveno pro tuto relaci. Nový klíč nebyl uložen, ale dříve uložený klíč může zůstat v systémové klíčence a po restartu se vrátit. Chcete-li ho odstranit, smažte položku GladOffice v aplikaci pro správu klíčenky.',
  forgetPartialDesktop:
    'Klíč je v tomto okně vypnutý, ale dříve uložený klíč může zůstat v systémové klíčence. Chcete-li ho odstranit, smažte položku GladOffice v aplikaci pro správu klíčenky.',
  forgetFailedDesktop:
    'Systémovou klíčenku se nepodařilo vymazat. Smažte položku GladOffice v aplikaci pro správu klíčenky.',
  help_customDesktop:
    'Používejte koncový bod, kterému důvěřujete. Musí podporovat POST /chat/completions. Desktopová aplikace posílá požadavky sama, takže CORS se neuplatňuje. HTTP je povoleno jen pro localhost nebo 127.0.0.1.',
  decisionsNoteDesktop:
    'V některých krocích se místo psaní vybírá, například vhodné rozvržení. Tyto úlohy řeší váš chatový model, pokud nezvolíte Jev, model pro rozhodování, přes OpenRouter nebo TypeSafe.',
  decisionsJevTypeSafe: 'Jev přes TypeSafe',
  typeSafeKey: 'Klíč API pro TypeSafe',
  help_jevTypeSafe:
    'Požadavky na rozhodnutí se pak posílají na api.typesafe.ai s tímto klíčem, jen když krok potřebuje rozhodnutí. Pro tento klíč platí výše uvedená volba zapamatování.',
  error_decisionsKeyTypeSafe: 'Zadejte svůj klíč API TypeSafe pro Jev.',
  error_decisionsKeyRejectedTypeSafe:
    'TypeSafe odmítl klíč pro rozhodování pomocí Jev. Zkontrolujte klíč v nastavení AI.',
  instructionsNoteApp:
    'Trvalé pokyny, které AI dodržuje v jednom editoru, například formáty čísel nebo pravidla značky. Ukládají se v GladOffice v tomto zařízení a odesílají se s každým požadavkem z tohoto editoru.',
  instructionsSavedApp: 'Uloženo v tomto zařízení.',
  rememberMobile: 'Zapamatovat klíče v tomto zařízení',
  rememberNoteMobile:
    'Nezaškrtnuto: jen v paměti, smaže se při zavření GladOffice. Zaškrtnuto: uložen v zabezpečeném úložišti tohoto zařízení (Android Keystore nebo iOS Keychain), dokud ho nezapomenete. Nikdy nepoužívejte sdílený klíč.',
  storageUnavailableMobile:
    'Zabezpečené úložiště v tomto zařízení není k dispozici. Klíče lze stále používat v paměti.',
  savedRememberedMobile:
    'Uloženo v zabezpečeném úložišti tohoto zařízení. Neproběhl žádný síťový požadavek.',
  sessionNotStoredMobile:
    'Připraveno pro tuto relaci. Nový klíč nebyl uložen, ale dříve uložený klíč může zůstat v tomto zařízení a po restartu se vrátit. Chcete-li ho odstranit, vymažte úložiště aplikace GladOffice v nastavení zařízení.',
  forgetPartialMobile:
    'Klíč je zatím vypnutý, ale dříve uložený klíč může zůstat v tomto zařízení. Chcete-li ho odstranit, vymažte úložiště aplikace GladOffice v nastavení zařízení.',
  forgetFailedMobile:
    'Zabezpečené úložiště v tomto zařízení se nepodařilo vymazat. Vymažte úložiště aplikace GladOffice v nastavení zařízení.',
  help_customMobile:
    'Používejte koncový bod, kterému důvěřujete. Musí podporovat POST /chat/completions. Aplikace posílá požadavky sama, takže CORS se neuplatňuje. HTTP je povoleno jen pro localhost nebo 127.0.0.1.',
} satisfies AiPanelStrings
