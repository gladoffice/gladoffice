// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  helpAbout: 'Informace: {topic}',
  notReady:
    'Nastavení bylo uloženo, ale asistent AI zůstane vypnutý, dokud test připojení neproběhne úspěšně.',
  byokNote:
    'GladOffice nemá vlastní server AI, účet ani kredity. S vybraným poskytovatelem se spojují jen tlačítka „Použít toto nastavení“, „Otestovat připojení“ a „Odeslat“ a příkazy AI, které spustíte. Poskytovatel si může za své služby účtovat poplatky.',
  provider: 'Poskytovatel',
  customProvider: 'Vlastní (kompatibilní s OpenAI)',
  customBaseUrl: 'Základní URL vlastního API',
  hostsLabel: 'Další hostitelé, ke kterým se aplikace může připojit (jeden na řádek)',
  hostsNote: 'Přidaní hostitelé se uplatní po opětovném načtení stránky.',
  hostNotAllowed:
    'Tato stránka se nesmí připojit k {host}. Přidejte jej v poli “Další hostitelé, ke kterým se aplikace může připojit” a stránku znovu načtěte.',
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
  savedRemembered:
    'Uloženo v tomto prohlížeči. Nic se neodešle, dokud nestisknete Odeslat nebo Otestovat připojení nebo nespustíte příkaz AI.',
  savedSession:
    'Připraveno. Klíč zůstane zachován, dokud se tato stránka nezavře nebo nenačte znovu. Nic se neodešle, dokud nestisknete Odeslat nebo Otestovat připojení nebo nespustíte příkaz AI.',
  sessionNotStored:
    'Připraveno pro tuto relaci. Nový klíč nebyl uložen, ale dříve uložený klíč může zůstat v úložišti prohlížeče a po obnovení se vrátit. Chcete-li ho odstranit, vymažte data tohoto webu v nastavení prohlížeče.',
  saveFailed: 'Nastavení se nepodařilo uložit.',
  forgotten: 'Klíč byl vymazán.',
  forgetPartial:
    'Klíč je pro tuto stránku vypnutý, ale dříve uložený klíč může zůstat v úložišti prohlížeče. Chcete-li ho odstranit, vymažte data tohoto webu v nastavení prohlížeče.',
  forgetFailed:
    'Úložiště prohlížeče se nepodařilo vymazat. Vymažte data tohoto webu v nastavení prohlížeče.',
  help_anthropic:
    'Požadavky jdou přímo na api.anthropic.com. Váš klíč a text, který odešlete, jdou jen tam.',
  help_openai:
    'Požadavky jdou přímo na api.openai.com. Klíč zůstává v tomto prohlížeči, kde by ho mohly přečíst jiné skripty a rozšíření na tomto webu, proto použijte klíč, který lze zrušit.',
  help_gemini:
    'Požadavky jdou přímo na generativelanguage.googleapis.com. Klíč putuje v hlavičce, nikdy v adrese.',
  help_custom:
    'Pro jakoukoli službu, která funguje jako chatové API od OpenAI. Zadejte její základní URL, která obvykle končí na /v1. Služba musí přijímat požadavky z webových stránek; Otestovat připojení vám řekne, jestli je nepřijímá. Prosté http:// funguje jen pro localhost.',
  error_provider: 'Vyberte podporovaného poskytovatele AI.',
  error_key: 'Zadejte svůj vlastní klíč API.',
  error_model: 'Zadejte ID modelu od svého poskytovatele.',
  error_modelSpaces: 'ID modelu nesmí obsahovat mezery.',
  error_baseUrl: 'Zadejte úplnou základní URL služby, například https://api.example.com/v1.',
  error_ipv6:
    'Pro místní koncové body HTTP použijte http://localhost nebo http://127.0.0.1. HTTP přes IPv6 blokují bezpečnostní zásady prohlížeče.',
  error_https: 'Vlastní koncové body musí používat HTTPS (nebo HTTP na localhost).',
  error_endpointParts:
    'Koncový bod nesmí obsahovat přihlašovací údaje, parametry dotazu ani fragment.',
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
  editor_music: 'Hudba',
  editor_svg: 'SVG',
  editor_scene3d: '3D',
  rememberDesktop: 'Zapamatovat klíče v systémové klíčence',
  rememberNoteDesktop:
    'Nezaškrtnuto: jen v paměti, smaže se při zavření GladOffice nebo obnovení tohoto okna. Zaškrtnuto: uložen v systémové klíčence (Keychain v macOS, Správce pověření ve Windows, Secret Service v Linuxu), dokud ho nezapomenete. Nikdy nepoužívejte sdílený klíč.',
  storageUnavailableDesktop:
    'Systémová klíčenka není k dispozici. Klíče lze stále používat v paměti.',
  savedRememberedDesktop:
    'Uloženo v systémové klíčence. Nic se neodešle, dokud nestisknete Odeslat nebo Otestovat připojení nebo nespustíte příkaz AI.',
  sessionNotStoredDesktop:
    'Připraveno pro tuto relaci. Nový klíč nebyl uložen, ale dříve uložený klíč může zůstat v systémové klíčence a po restartu se vrátit. Chcete-li ho odstranit, smažte položku GladOffice v aplikaci pro správu klíčenky.',
  forgetPartialDesktop:
    'Klíč je v tomto okně vypnutý, ale dříve uložený klíč může zůstat v systémové klíčence. Chcete-li ho odstranit, smažte položku GladOffice v aplikaci pro správu klíčenky.',
  forgetFailedDesktop:
    'Systémovou klíčenku se nepodařilo vymazat. Smažte položku GladOffice v aplikaci pro správu klíčenky.',
  help_customDesktop:
    'Pro jakoukoli službu, která funguje jako chatové API od OpenAI. Zadejte její základní URL, která obvykle končí na /v1. Prosté http:// funguje jen pro localhost.',
  instructionsNoteApp:
    'Trvalé pokyny, které AI dodržuje v jednom editoru, například formáty čísel nebo pravidla značky. Ukládají se v GladOffice v tomto zařízení a odesílají se s každým požadavkem z tohoto editoru.',
  instructionsSavedApp: 'Uloženo v tomto zařízení.',
  rememberMobile: 'Zapamatovat klíče v tomto zařízení',
  rememberNoteMobile:
    'Nezaškrtnuto: jen v paměti, smaže se při zavření GladOffice. Zaškrtnuto: uložen v zabezpečeném úložišti tohoto zařízení (Android Keystore nebo iOS Keychain), dokud ho nezapomenete. Nikdy nepoužívejte sdílený klíč.',
  storageUnavailableMobile:
    'Zabezpečené úložiště v tomto zařízení není k dispozici. Klíče lze stále používat v paměti.',
  savedRememberedMobile:
    'Uloženo v zabezpečeném úložišti tohoto zařízení. Nic se neodešle, dokud nestisknete Odeslat nebo Otestovat připojení nebo nespustíte příkaz AI.',
  sessionNotStoredMobile:
    'Připraveno pro tuto relaci. Nový klíč nebyl uložen, ale dříve uložený klíč může zůstat v tomto zařízení a po restartu se vrátit. Chcete-li ho odstranit, vymažte úložiště aplikace GladOffice v nastavení zařízení.',
  forgetPartialMobile:
    'Klíč je zatím vypnutý, ale dříve uložený klíč může zůstat v tomto zařízení. Chcete-li ho odstranit, vymažte úložiště aplikace GladOffice v nastavení zařízení.',
  forgetFailedMobile:
    'Zabezpečené úložiště v tomto zařízení se nepodařilo vymazat. Vymažte úložiště aplikace GladOffice v nastavení zařízení.',
  help_customMobile:
    'Pro jakoukoli službu, která funguje jako chatové API od OpenAI. Zadejte její základní URL, která obvykle končí na /v1. Prosté http:// funguje jen pro localhost.',
  // Presets, thinking and Test connection (docs/spec/ai.md, Settings).
  help_deepseek:
    'Požadavky jdou přímo na api.deepseek.com. Klíč vytvoříte na platform.deepseek.com. deepseek-flash umí číst obrázky, takže se dokáže podívat na vykreslené stránky; deepseek-v4-pro čte jen text.',
  help_openrouter:
    'Požadavky jdou přímo na openrouter.ai, který je předá modelu, který si vyberete. Klíč vytvoříte na openrouter.ai; Otestovat připojení vypíše jeho ID modelů.',
  thinkingMode: 'Přemýšlení',
  thinkingAuto: 'Automaticky (podle editoru)',
  thinkingOn: 'Vždy zapnuto',
  thinkingOff: 'Vždy vypnuto',
  thinkingModeNote:
    'Přemýšlení je pomalejší, ale model dělá méně chyb. Automaticky model přemýšlí v dokumentech, tabulkách, PDF a kódu, kde záleží na přesnosti, a rychleji odpovídá v návrzích, webech, aplikacích, prezentacích a hudbě.',
  pictures: 'Tento model umí číst obrázky',
  picturesNote:
    'Zaškrtněte, pokud model přijímá obrázky (vykreslené stránky, přiložené obrázky, poznámky). Otestovat připojení volbu zaškrtne, když to poskytovatel uvede.',
  modelReadsPictures: 'čte obrázky',
  modelTextOnly: 'jen text',
  testConnection: 'Otestovat připojení',
  testing: 'Připojení se testuje…',
  testOk: 'Připojeno. Klíč funguje a model “{model}” je k dispozici.',
  testPictures: 'Umí číst obrázky, takže se dokáže podívat na vykreslené stránky.',
  testNoPictures: 'Neumí číst obrázky, takže se nedokáže podívat na vykreslené stránky.',
  testModelMissing:
    'Připojeno a klíč funguje, ale tento poskytovatel model “{model}” nenabízí. Vyberte jedno z jeho ID modelů.',
  // What went wrong with a provider request (docs/spec/ai.md, Provider problems).
  problem_key:
    'Poskytovatel odmítl klíč API. Zkontrolujte, že jste zkopírovali celý klíč a že je stále aktivní.',
  problem_rateLimit:
    'Byl dosažen limit četnosti požadavků nebo kvóta poskytovatele. Chvíli počkejte, nebo si u poskytovatele zkontrolujte tarif a zůstatek.',
  problem_notFound:
    'Na této adrese se nic nenašlo. Zkontrolujte základní URL: obvykle končí na /v1, bez /chat/completions.',
  problem_model: 'Poskytovatel toto ID modelu nezná. Zkontrolujte ID modelu v nastavení AI.',
  problem_tooLarge:
    'Požadavek byl pro model příliš velký. Začněte novou konverzaci nebo přiložte méně nebo menší soubory.',
  problem_badRequest:
    'Poskytovatel požadavek odmítl. Zkontrolujte ID modelu v nastavení AI; některé modely nepřijímají obrázky ani nástroje.',
  problem_server: 'Poskytovatel měl problém na své straně. Zkuste to za chvíli znovu.',
  problem_unreachable:
    'Poskytovatele se nepodařilo kontaktovat. Zkontrolujte připojení a adresu. Některé služby nepřijímají požadavky z webových stránek.',
  problem_unreachableDesktop:
    'Poskytovatele se nepodařilo kontaktovat. Zkontrolujte připojení a adresu v nastavení AI.',
  problem_connectionLost:
    'Spojení s poskytovatelem se přerušilo dřív, než odpověď skončila. Zkuste to znovu.',
  problem_invalidResponse:
    'Poskytovatel poslal odpověď, kterou GladOffice nedokázal přečíst. Zkuste to znovu; pokud se to opakuje, zkuste jiný model.',
  localAgent: 'Místní agent (ACP)',
  help_acp:
    'Nainstalujte si do tohoto počítače agenta AI pro programování a přihlaste se k němu. Požadavky se účtují v rámci vašeho předplatného u poskytovatele agenta. GladOffice ho spustí až po stisknutí tlačítka „Odeslat“.',
  acpAgent: 'Agent',
  acpCustomAgent: 'Vlastní agent',
  acpCommand: 'Příkaz',
  acpTermsNote: 'Na použití agenta se zde vztahují podmínky jeho dodavatele.',
  acpChecking: 'Hledá se agent…',
  acpFound: 'Nalezeno: {path}',
  acpNotFound: 'Agent se v tomto počítači nenašel. Nainstalujte ho:',
  acpLogin: 'Poté se přihlaste:',
  acpNeedsExtension: 'Je potřeba rozšíření GladOffice pro prohlížeč a konektor.',
  acpConnectorLink: 'Získat rozšíření a konektor',
  acpSetup: 'Poté nastavte konektor:',
  acpNeedsConnector: 'Je potřeba konektor GladOffice. Nastavte ho:',
  copyCommand: 'Kopírovat',
  commandCopied: 'Zkopírováno',
  error_agent: 'Vyberte místního agenta.',
  acpProblem_noHost:
    'Místní agenti potřebují buď rozšíření GladOffice pro prohlížeč a konektor, nebo aplikaci pro počítač. Podívejte se do nastavení AI.',
  acpProblem_notFound:
    'V tomto počítači se nepodařilo najít příkaz pro spuštění agenta. Podívejte se do nastavení AI.',
  acpProblem_noConnector:
    'Agent se nemůže spojit s GladOffice, protože konektor není nastavený. Podívejte se do nastavení AI.',
  acpProblem_start: 'Agent se nespustil nebo neodpověděl.',
  acpProblem_login: 'Agent vyžaduje přihlášení. Přihlaste se v terminálu a zkuste to znovu:',
  acpProblem_exited: 'Agent se neočekávaně ukončil. Zkuste to znovu.',
  acpProblem_refused: 'Agent požadavek odmítl.',
  acpProblem_protocol: 'Agent poslal odpověď, kterou GladOffice nedokázal přečíst.',
  acpProblem_off:
    'Místní agenti jsou vypnutí nebo tento agent není zaškrtnutý. Povolte ho v nastavení rozšíření GladOffice.',
  acpProblem_offDesktop:
    'Místní agenti jsou vypnutí nebo tento agent není zaškrtnutý. Povolte ho v nastavení AI v části „Místní agenti v tomto počítači“.',
  acpOff: 'Zapněte tuto možnost v nastavení rozšíření GladOffice.',
  acpOffDesktop: 'Zapněte tuto možnost níže v části „Místní agenti v tomto počítači“.',
  acpNoneTicked: 'Zaškrtněte agenta v nastavení rozšíření GladOffice.',
  acpNoneTickedDesktop: 'Zaškrtněte agenta níže.',
  acpOpenSettings: 'Otevřít nastavení rozšíření',
  acpLocalTitle: 'Místní agenti v tomto počítači',
  acpSwitch: 'Povolit GladOffice používat místní agenty AI',
  acpNoticeLead:
    'Po zapnutí této možnosti mohou stránky GladOffice v tomto počítači spouštět agenty AI, které níže zaškrtnete. Tito agenti budou k úpravám vašich dokumentů používat váš účet a předplatné.',
  acpNoticeTrust:
    'Musíte důvěřovat webu gladoffice.com. Kód běžící na tomto webu může spouštět agenty, které zaškrtnete, a vaším jménem odpovídat na jejich žádosti o oprávnění.',
  acpNoticeTerms:
    'Před použitím agenta ověřte, že podmínky jeho poskytovatele dovolují, aby vaše předplatné tímto způsobem využívala aplikace třetí strany. Někteří poskytovatelé to zakazují. Například předplatné Claude od společnosti Anthropic zde nelze použít.',
  acpNoticeResponsible:
    'Za následky porušení podmínek poskytovatele odpovídáte vy. Může jít například o omezení nebo zrušení účtu.',
  acpNoticeTurnOff: 'Pokud tuto možnost nepotřebujete, vypněte ji.',
  acpUnderstand: 'Rozumím',
  acpAllowed: 'Agenti, které může GladOffice spouštět',
  acpSaveFailed: 'Nastavení se nepodařilo uložit.',
  acpSaved: 'Uloženo.',
  acpSaveCancelled: 'Ukládání bylo zrušeno. Nic se nezměnilo.',
  copyPromptProvider: 'Kopírovat pokyn do mého nástroje AI (přes MCP)',
  help_prompt:
    'Odtud se nic neodesílá. Každá akce AI zkopíruje pokyn. Vložte ho do svého nástroje AI připojeného k serveru MCP sady GladOffice. Nástroj pak upraví otevřený dokument. Připojení nastavíte příkazem „npx gladoffice setup“.',
  problem_offline:
    'V nastavení je zapnutá možnost „Pracovat zcela offline“, proto se nic neodeslalo. Chcete-li použít tohoto poskytovatele, vypněte ji.',
  acpProblem_offline:
    'V nastavení je zapnutá možnost „Pracovat zcela offline“, proto se místní agenti nespustí. Chcete-li některého použít, vypněte ji.',
  encryptKey: 'Šifrovat klíč API přístupovou frází',
  encryptKeyNote:
    'Klíč se ukládá zašifrovaný. Aplikace se na přístupovou frázi zeptá jednou na každé stránce, před prvním požadavkem. Zapomenutou frázi nelze obnovit. Zvolte „Zapomenout klíč“ a zadejte klíč znovu.',
  passphrase: 'Přístupová fráze',
  passphraseConfirm: 'Potvrzení přístupové fráze',
  passphraseKeep: 'Chcete-li ponechat současnou přístupovou frázi, nechte pole prázdné',
  error_passphrase: 'Do obou polí zadejte stejnou přístupovou frázi.',
  error_locked:
    'Klíč je stále uzamčený. Chcete-li tato nastavení změnit, zadejte jeho přístupovou frázi.',
  unlockTitle: 'Odemknout klíč API',
  unlockText: 'Zadejte přístupovou frázi, kterou je v tomto prohlížeči zašifrován váš klíč API.',
  unlockWrong: 'Nesprávná přístupová fráze.',
  unlockButton: 'Odemknout',
  unlockCancel: 'Zrušit',
  problem_quota:
    'Na účtu u tohoto poskytovatele už nezbývá kredit ani kvóta. Zkontrolujte u poskytovatele svůj tarif a zůstatek.',
} satisfies AiPanelStrings
