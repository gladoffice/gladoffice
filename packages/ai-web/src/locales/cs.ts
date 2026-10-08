// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'Poskytovatel AI a nastavení místního klíče',
  byokTitle: 'Použijte vlastní klíč',
  byokNote:
    'GladOffice nemá žádný server AI, účet ani kredity. Vybraného poskytovatele kontaktuje jen kliknutí na Odeslat, což může znamenat poplatky za jeho API.',
  provider: 'Poskytovatel',
  customProvider: 'Vlastní kompatibilní s OpenAI',
  customBaseUrl: 'Základní URL vlastního API',
  modelId: 'ID modelu',
  modelPlaceholder: 'Použijte ID modelu od svého poskytovatele',
  apiKey: 'Klíč API',
  remember: 'Zapamatovat klíč v tomto prohlížeči',
  rememberNote:
    'Nezaškrtnuto: jen v paměti, smaže se při zavření nebo obnovení stránky. Zaškrtnuto: uložen nešifrovaně v tomto profilu prohlížeče, dokud ho nezapomenete nebo nevymažete data webu. Skripty z tohoto původu a rozšíření prohlížeče k němu mohou mít přístup. Nikdy nepoužívejte sdílený klíč.',
  useSettings: 'Použít toto nastavení',
  forgetKey: 'Zapomenout klíč',
  askTitle: 'Zeptat se AI',
  askNote:
    'Odpovědi jsou návrhy. Před použitím je zkontrolujte. Tento panel dokumenty automaticky neupravuje.',
  conversation: 'Konverzace s AI',
  yourMessage: 'Vaše zpráva',
  promptPlaceholder: 'Napište požadavek nebo vložte text, se kterým chcete pomoci',
  includeContext: 'Zahrnout do tohoto požadavku text aktuálního dokumentu',
  send: 'Odeslat poskytovateli',
  stop: 'Zastavit',
  storageUnavailable:
    'Úložiště prohlížeče není k dispozici. Klíče lze tam, kde je to povoleno, stále používat v paměti.',
  savedRemembered: 'Uloženo v tomto prohlížeči. Neproběhl žádný síťový požadavek.',
  savedSession: 'Připraveno pro tuto relaci. Neproběhl žádný síťový požadavek.',
  sessionNotStored:
    'Připraveno pro tuto relaci. Nový klíč nebyl uložen, ale dříve uložený klíč může zůstat v úložišti prohlížeče a po obnovení se vrátit. Chcete-li ho odstranit, vymažte data tohoto webu v nastavení prohlížeče.',
  saveFailed: 'Nastavení se nepodařilo uložit.',
  forgotten: 'Klíč a tato konverzace byly vymazány.',
  forgetPartial:
    'Klíč je pro tuto stránku vypnutý, ale dříve uložený klíč může zůstat v úložišti prohlížeče. Chcete-li ho odstranit, vymažte data tohoto webu v nastavení prohlížeče.',
  forgetFailed:
    'Úložiště prohlížeče se nepodařilo vymazat. Vymažte data tohoto webu v nastavení prohlížeče.',
  chooseProviderFirst: 'Nejprve výše vyberte poskytovatele a použijte nastavení klíče.',
  waitingFor: 'Čeká se na {provider}…',
  you: 'Vy',
  ai: 'AI',
  noText: 'Nebyl vrácen žádný text.',
  maxTokens: 'Poskytovatel se zastavil na limitu výstupních tokenů.',
  requestFailed: 'Požadavek na AI selhal.',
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
} satisfies AiPanelStrings
