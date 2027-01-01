// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: 'Otevřít {brand}',
  navAbout: 'O aplikaci',
  navPrivacy: 'Soukromí',
  navLicenses: 'Licence',
  navStyles: 'Styly',
  navHelp: 'Nápověda',
  navDocs: 'Dokumentace',
  opensInNewTab: 'otevře se na nové kartě',

  // Not found (404.html)
  notFoundTitle: 'Stránka nenalezena',
  notFoundText: 'Na této adrese nic není. Odkaz může být zastaralý nebo chybně zadaný.',

  // About
  aboutTitle: 'O aplikaci {brand}',
  aboutDescription:
    'Co je tato aplikace a co umí, která verze je online, kde najdete zdrojový kód a licence a jak nás kontaktovat.',
  aboutIntro:
    '{brand} je bezplatný kancelářský balík s otevřeným zdrojovým kódem pro prohlížeč i počítač.',
  aboutApps:
    'Umožňuje pracovat s dokumenty, tabulkami, prezentacemi, PDF, grafikou, návrhy webů a aplikací, videem, obrázky, vektorovými kresbami, hudbou, zvukem, kódem a textem.',
  aboutNoAccount: 'Bez účtu a bez sledování.',
  aboutOffline: 'Funguje offline.',
  aboutLocal: 'Vaše soubory zůstávají ve vašem zařízení.',
  aboutFormats: 'Otevírá a ukládá soubory ve formátech Word, Excel, PowerPoint a PDF.',
  aboutAi:
    'Funkce AI s vlastním poskytovatelem jsou volitelné. Rozpoznávání textu, odstraňování pozadí a objektů i převod textu na řeč probíhají na vašem zařízení.',
  versionHeading: 'Verze',
  version: 'Verze {version}',
  licensesPointer: 'Zdrojový kód, licence a oprávnění: {licenses}.',
  footerLicence: 'Text {text} · Obrázky {pictures} · Kód {code}',
  connectorPointer:
    'Nástroje AI ve vašem počítači, jako jsou Claude Code nebo Codex, mohou v GladOffice pracovat prostřednictvím nástroje {connector}.',
  licenseLink: 'Licence',
  thirdPartyNotices: 'Oznámení třetích stran',
  noticeLink: 'Oznámení',
  converterText:
    'Volitelný převodník otevírá a ukládá starší soubory Office a OpenDocument (doc, xls, ppt, odt, ods, odp a rtf) pomocí programu LibreOffice zkompilovaného pro WebAssembly, který je k dispozici pod licencí Mozilla Public License 2.0. Jeho zdrojový kód: {libreoffice}. Naše úpravy tohoto programu a skripty pro jeho sestavení: {buildScripts}.',
  contactHeading: 'Kontakt',
  contactText: 'Dotazy a návrhy uvítáme na adrese {email}.',
  privacyPointer: 'Jak GladOffice nakládá s vašimi údaji: {privacy}.',

  // Licences & credits
  licensesTitle: 'Licence a autorské údaje',
  licensesDescription:
    'Licence, oprávnění a autorské údaje týkající se GladOffice, jeho knihoven a děl, která s ním vytváříte.',
  openSourceHeading: 'Otevřený zdrojový kód',
  openSourceText:
    'Otevřený zdrojový kód GladOffice je dostupný pod licencí Apache License 2.0 ({license}) a najdete ho na {github}. Komponenty třetích stran si zachovávají vlastní licence.',
  ownershipHeading: 'Vaše soubory jsou vaše',
  ownershipText:
    'Dokumenty a další díla, která vytváříte, jsou vaše. Nenárokujeme si na ně žádná práva.',
  permissionHeading: 'Dodatečné oprávnění pro vaše díla',
  permissionText:
    'Navíc lze dokumenty, snímky, weby, videa, hudbu a další díla, která vytvoříte pomocí šablon, obrázků, ikon, hudby a zvuků GladOffice, používat k jakémukoli účelu, včetně komerčního využití, bez uvedení autora a bez přiložení licenčního oznámení.',
  permissionScope:
    'Toto oprávnění se týká vašich děl. Písma a komponenty třetích stran si zachovávají vlastní licence.',
  templatesHeading: 'Šablony',
  templatesText: 'Šablony GladOffice vytvářejí jeho přispěvatelé s pomocí AI.',
  websiteTextHeading: 'Texty na webech a prompty',
  websiteText:
    'Na texty dostupné pouze na webech GladOffice, tedy na popisy stylů na webu Styly a články na webu Nápověda, se vztahuje licence {ccBySa}. Texty dodávané také s aplikací nebo s nástrojem pro příkazový řádek, například příručky pro AI a nápověda v aplikaci, mají stejně jako kód licenci Apache 2.0.',
  promptsText:
    'Prompty, které si můžete zkopírovat z webu Styly GladOffice a z aplikace, jsou uvolněny jako volná díla podle {cc0}.',
  promptsCheck:
    'Než použijete výsledek, který AI vytvořila podle promptu, zkontrolujte ho a ověřte, zda neporušuje něčí práva.',
  picturesHeading: 'Obrázky',
  picturesText:
    'Obrázky GladOffice vytvářejí jeho přispěvatelé s pomocí AI a uvolňují je jako volná díla podle CC0 1.0 Universal.',
  illustrationsText:
    'Některé postavy v knihovně SVG grafik jsou kresby ze čtyř sad uvolněných jako volná díla podle CC0 1.0. Sady Humaaans a Open Peeps vytvořil Pablo Stanley, sady Toon Characters 1 a Shape Characters vytvořil Kenney. Děkujeme jejich autorům. Pro GladOffice byly kresby znovu rozděleny na samostatné části a opatřeny kostrou pro animaci. Postavy ze sady Open Peeps byly vybarveny její oficiální paletou barev. Zdroj každé kresby je uveden v dokumentu {assets}.',
  iconsHeading: 'Ikony',
  iconLibrariesText:
    'Ikony pocházejí z knihoven ikon třetích stran: Phosphor Icons, Octicons a Fluent UI System Icons pod licencí MIT a Lucide pod licencí ISC. Úplné znění jejich licencí je v dokumentu {notices}.',
  fontsHeading: 'Písma',
  fontsText:
    'Všechny rodiny písem zahrnuté v GladOffice jsou pod licencí SIL Open Font License (OFL) nebo Apache 2.0. Jejich vkládání do dokumentů je povoleno. Vyhrazené názvy písem a případná místní přejmenování jsou zdokumentovány v dokumentu {notice} a v licencích písem v dokumentu {notices}. Soubory písem pod licencí OFL nesmějí být prodávány samostatně.',
  musicHeading: 'Hudba a zvuky',
  musicIntro:
    'Hudba a zvuky v GladOffice jsou uloženy jako notové zápisy nebo jako parametry syntézy v kódu, nikoli jako nahrávky.',
  musicScores:
    'Soubor .gladmusic obsahuje notová data: noty, rytmus a výběr nástroje. Soubory s notovými zápisy původních i klasických skladeb jsou pod CC0 1.0 Universal; viz {scoreLicense}.',
  musicSources:
    'Notové zápisy klasických skladeb pocházejí z tištěných vydání, která jsou volnými díly, a z digitálních zápisů pod CC0 nebo z digitálních zápisů, které jsou volnými díly. Děkujeme projektům OpenScore, PDMX, Mutopia a dalším zdrojům uvedeným v dokumentu {notice}.',
  musicSynth:
    'Zvuk ve vašem prohlížeči vytváří syntezátor GladOffice (kód pod licencí Apache-2.0). Zvuky nástrojů jsou uloženy v souborech parametrů tohoto syntezátoru, které jsou součástí softwaru pod licencí Apache-2.0. Parametry byly vyladěny podle nahrávek pod CC0 nebo podle nahrávek, které jsou volnými díly. Tyto nahrávky nejsou součástí distribuce. Zdroje jsou uvedeny v dokumentech {notice} a {assets}.',
  musicEffects:
    'Zvukové efekty vytváří syntezátor z parametrů syntézy definovaných v kódu (Apache-2.0). Některé z těchto parametrů byly odvozeny analýzou referenčních nahrávek, které nejsou součástí distribuce. Viz oddíl „Sound effects analysed from recordings“ v dokumentu {assets}.',
  musicExports:
    'Hudba a zvuky, které exportujete nebo vložíte do svých prezentací, jsou vašimi díly podle výše uvedeného dodatečného oprávnění. To zahrnuje MP3, WAV, FLAC, M4A, notové zápisy ve formátech PDF/PNG/SVG a videa.',
  builtOnHeading: 'Použité technologie a zdrojový kód',
  builtOnIntro:
    'GladOffice používá především následující jádra a knihovny třetích stran (mimo jiné):',
  builtOnSvelte: 'Svelte (téměř celé rozhraní kromě Sheets);',
  builtOnText:
    'GenOffice od společnosti Mainfunc, Inc. (Genspark), Apache-2.0 (editor dokumentů a jádra, která čtou, zapisují a převádějí soubory .docx, .xlsx a .pptx);',
  builtOnDocs: 'Tiptap a ProseMirror (Docs);',
  builtOnSheets: 'Univer, React, IronCalc a Calamine (Sheets);',
  builtOnPdf:
    'PDFium, PDF.js, pdf-lib, Tesseract a QuickJS (PDF; Tesseract rozpoznává i text v obrázcích);',
  builtOnCode: 'CodeMirror, marked, KaTeX a Mermaid (Code & Text);',
  builtOnMusic: 'VexFlow a tonal (Music);',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz a Mediabunny (rozvržení, písma a video).',
  builtOn3d: 'three.js (3D modely a scény).',
  builtOnPictures:
    'ONNX Runtime, U²-Net (odstraňování pozadí obrázků) a MI-GAN (odstraňování objektů a vad; model byl trénován na datové sadě Places2, kterou autoři poskytují pro akademický výzkum a vzdělávání);',
  builtOnUpscale:
    'Real-ESRGAN (zvětšování obrázků; autoři model natrénovali na sadách obrázků DF2K a OST, přičemž sada DIV2K, která je součástí DF2K, je „zpřístupněna pouze pro účely akademického výzkumu“);',
  builtOnSpeech:
    'Kokoro, CMUdict, jieba a pypinyin (offline převod textu na řeč; trénovací data čínských hlasů Kokoro byla licencována od LongMaoData).',
  builtOnSpeechToText: 'Whisper, Silero VAD a OpenCC (offline převod řeči na text);',
  enginesText:
    'Jejich licence a autorské údaje jsou v dokumentu {notices}; další poděkování jsou v dokumentu {notice}.',
  mtxText:
    'Dekodér MicroType Express (MTX) je pod licencí MPL-2.0. Jeho zdrojový kód je v repozitáři na cestě {mtx}.',
  trademarksHeading: 'Prohlášení',
  trademarksText:
    'GladOffice je nezávislý projekt. Není spojen se společnostmi Microsoft, Adobe, Genspark ani s žádnou jinou společností či organizací. Word, Excel, PowerPoint, PDF a další uvedené názvy jsou ochrannými známkami příslušných vlastníků a používají se pouze k popisu kompatibility souborových formátů.',
  sourceStatementText:
    'V rámci tohoto projektu nebyl žádný proprietární software s uzavřeným zdrojovým kódem disassemblován ani podroben zpětnému inženýrství. Veškerý externí kód a knihovny, které projekt používá, jsou svobodné a mají otevřený zdrojový kód pod permisivními licencemi (například MIT, Apache 2.0 a BSD) nebo licencemi se slabým copyleftem (MPL 2.0); projekt nepoužívá žádný kód pod licencemi se silným copyleftem, jako jsou GPL, AGPL nebo LGPL.',
  copyrightHeading: 'Otázky autorských práv',
  copyrightText:
    'Pokud máte obavy týkající se autorských práv, kontaktujte nás prosím na adrese {email} a uveďte dotčenou položku a podrobnosti, abychom mohli věc prošetřit.',
  scoreLicenseLink: 'Licence notových zápisů (CC0 1.0)',
  assetModificationsLink: 'Úpravy podkladů',

  // Connector (connector.html)
  connectorTitle: 'Konektor GladOffice',
  connectorDescription:
    'Nainstalujte si konektor GladOffice, malý program, který nástrojům AI ve vašem počítači umožňuje pracovat s GladOffice.',
  connectorIntro:
    'Nástroje AI ve vašem počítači, jako jsou Claude Code, Codex nebo Cursor, pracují s GladOffice prostřednictvím malého programu ve stejném počítači: konektoru GladOffice. Webová stránka ani rozšíření prohlížeče takovým programem být nemohou, proto jej jednou nainstalujete mimo prohlížeč.',
  connectorInstallHeading: 'Instalace',
  connectorNode:
    'Konektor vyžaduje Node.js 22.12 nebo novější. V terminálu spusťte příkaz pro svůj systém: v jediném kroku propojí vaše prohlížeče a nástroje AI.',
  connectorMacLinux: 'macOS a Linux',
  connectorWindows: 'Windows (PowerShell)',
  connectorDevelopers: 'Vývojáři (npm)',
  connectorAfter:
    'Poté restartujte nástroje AI, které již byly spuštěné, aby konektor našly, a v rozšíření GladOffice pro prohlížeč vyberte Zkusit znovu.',
  connectorRemoveHeading: 'Odstranění',
  connectorRemove: 'Chcete-li své prohlížeče a nástroje AI opět odpojit, spusťte:',
  connectorReleases:
    'Instalační skripty jsou součástí každého vydání GladOffice ({releases}). Zkontrolují přítomnost Node.js a poté spustí výše uvedený příkaz pro nastavení.',
  copy: 'Kopírovat',
  copied: 'Zkopírováno',

  // Privacy
  privacyTitle: 'Soukromí',
  privacyDescription:
    'GladOffice o vás nic neshromažďuje. Vaše dokumenty nikdy neopustí vaše zařízení.',
  privacyIntro:
    'GladOffice běží ve vašem prohlížeči. Nic o vás neshromažďujeme a vaše dokumenty nikdy neopustí vaše zařízení.',
  noneHeading: 'Co nemáme',
  noneAnalytics: 'Žádná analytika ani statistiky jakéhokoli druhu.',
  noneTracking: 'Žádná reklama ani sledování pomocí zásuvných modulů sociálních sítí.',
  noneAccounts: 'Žádné účty.',
  noneCookies:
    'Na server se neodesílají žádné soubory cookie ani podobné údaje. GladOffice uchovává v prohlížeči údaje pouze kvůli fungování aplikace: nastavení, například jazyk, motiv a jméno zadané pro komentáře, seznam posledních souborů a kopie pro obnovení. Údaje zůstávají v prohlížeči, mezi zařízeními se nikdy nesynchronizují a odstraní se, když smažete data tohoto webu v prohlížeči. V Nastavení můžete nastavení exportovat do souboru, případně i s dokumenty uloženými v prohlížeči, a znovu je importovat. Soubor zůstane tam, kam ho uložíte. Klíče poskytovatelů AI se nikdy neexportují. Samotný web je statický. Aplikace běží lokálně v prohlížeči.',
  noneFonts:
    'Žádná externí písma. Všechna písma jsou hostována na naší vlastní doméně; nepoužíváme Google Fonts ani žádnou jinou službu poskytující písma.',
  noneResources:
    'Žádné externí zdroje. Šablony a další soubory jsou hostovány na naší vlastní doméně; nepoužíváme přímé načítání obsahu z jiných webů ani jejich obsah nevkládáme.',
  documentsHeading: 'Vaše dokumenty',
  documentsText:
    'Dokumenty, které otevíráte, vytváříte a upravujete, nikdy neopustí vaše zařízení. Kromě toho, co putuje k poskytovateli AI (viz níže), existují tři výjimky a všechny spouštíte vy. Když jiný web pošle soubor do GladOffice a vy souhlasíte s jeho otevřením, při uložení se upravený soubor odešle zpět na tento web. Ovládání telefonem v desktopové aplikaci posílá snímky a vaše poznámky řečníka do telefonu po místní síti bez šifrování. Když publikujete web, jeho soubory se odešlou do služby, kterou jste zvolili (viz níže).Seznam posledních souborů a kopie pro obnovení neuložené práce zůstávají v úložišti prohlížeče (IndexedDB). Mezipaměť pro práci offline obsahuje pouze aplikaci a soubory stažené z našich webů (šablony, obrázky, hudbu a písma a po prvním použití příslušných funkcí také převodník, data pro rozpoznávání textu, modely AI a hlasy), nikdy vaše dokumenty.',
  aiHeading: 'AI',
  aiText:
    'AI je ve výchozím nastavení vypnutá. Po nastavení vlastního poskytovatele AI se k němu obsah odesílá přímo z prohlížeče jen tehdy, když stisknete „Odeslat“ nebo spustíte příkaz AI, například „Přeložit dokument“, „Zkontrolovat pravopis“ nebo „Vygenerovat obrázek“. „Otestovat připojení“ a „Použít toto nastavení“ odešlou krátký test. Naše servery přenos nezprostředkovávají a klíče zůstávají na vašem zařízení. Rozpoznávání textu, rozpoznávání řeči, odstraňování pozadí, odstraňování objektů pomocí AI, Chytré zvětšení a vylepšení, Chytré odšumění a převod textu na řeč poskytovatele nepotřebují: probíhají na vašem zařízení s modely a daty staženými z našeho webu při prvním použití a zpracovaný obsah zůstává na vašem zařízení.',
  externalHeading: 'Externí obsah v dokumentech',
  externalText:
    'Obrázky z jiných webů, na které dokument odkazuje, se nenačítají. GladOffice místo nich zobrazí zástupný prvek nebo odkaz, takže otevření dokumentu nikdy nevyvolá požadavek na jiný web. Vložený obsah, který sami přidáte v aplikacích Design, Website & App a Slides, například video nebo mapu, se načte ze zdrojového webu až po stisknutí tlačítka Náhled. Exportovaný web jej načítá obvyklým způsobem. Když podepíšete dokument s časovým razítkem, na vámi zadaný server časových razítek se odešle pouze otisk podpisu.',
  publishHeading: 'Publikování webu',
  publishText:
    'Když stisknete „Publikovat“, GladOffice odešle soubory webu a váš přístupový token nebo přihlášení přímo z vašeho zařízení do služby, kterou jste zvolili, Cloudflare nebo GitHub, a nikomu jinému. Přímo s touto službou GladOffice komunikuje také tehdy, když stisknete „Přihlásit se“ nebo když otevíráte či ukládáte články publikovaného webu. Jinak se nic neodesílá, dokud nestisknete „Publikovat“. Publikovaný web může otevřít kdokoli a soubory veřejného repozitáře vidí všichni.',
  publishToken:
    'Token ani přihlášení nikdy nejsou součástí dokumentu ani zálohy nastavení. V desktopové aplikaci jsou uloženy v klíčence vašeho systému, a pokud žádná není, jen do zavření aplikace; příkazový řádek ukládá své přihlášení do souboru, který můžete číst jen vy. Ve webové aplikaci, která publikuje pouze na GitHub, zůstává token v paměti, dokud stránku nezavřete nebo znovu nenačtete, nebo, pokud se rozhodnete si ho zapamatovat, je nešifrovaně uložen v tomto prohlížeči, dokud nevymažete data webu. Tlačítko „Zapomenout token“ nebo „Odhlásit se“ je kdykoli odstraní.',
  publishKept:
    'Dokument si pamatuje, kde web je: u služby Cloudflare účet, název a adresu, u služby GitHub repozitář, větev a složku. V repozitáři je také interní ID dokumentu a seznam souborů webu.',
  logsHeading: 'Protokoly serveru',
  logsText:
    'Web tvoří statické stránky hostované u Cloudflare; neprovozujeme vlastní server a neuchováváme protokoly přístupu. Za účelem doručování stránek a blokování útoků zpracovává Cloudflare technické údaje o každé návštěvě (například IP adresu a údaje o prohlížeči a v případě potřeby také bezpečnostní soubor cookie) podle {cloudflarePolicy}, nikoli pod naší kontrolou. Vypnuli jsme všechny volitelné statistické funkce Cloudflare (například Web Analytics a přehledy výkonu prohlížeče) a naše stránky neobsahují žádný analytický skript jakéhokoli druhu; ovládací panel zobrazuje pouze souhrnné počty, které platforma standardně poskytuje, nikdy jednotlivé návštěvníky.',
  cloudflarePolicy: 'vlastních zásad ochrany soukromí',
  logsOtherSites:
    'Stejným způsobem jsou hostovány naše další weby pod gladoffice.com (šablony: tmpl…; písma: font…; obrázky: img…; obrázky webu se styly: thumb… a preview…; repozitář balíčků pro počítačovou aplikaci: apt…) i soubory převodníku dokumentů.',
  extensionHeading: 'Rozšíření prohlížeče a nástroje AI ve vašem počítači',
  extensionText:
    'Rozšíření GladOffice pro prohlížeč je volitelné. Funguje pouze na gladoffice.com, žádá o dvě oprávnění (ke komunikaci s programem ve vašem počítači a k ukládání vlastního nastavení), nic neshromažďuje ani nic neposílá na internet. Pouze předává zprávy mezi stránkou GladOffice a nástrojem příkazového řádku GladOffice ve vašem počítači. Jeho prostřednictvím může nástroj AI, který sami spustíte, číst a upravovat dokumenty otevřené na stránce. Žádné připojení se nenaváže, dokud ho na stránce nepovolíte. Po dobu připojení vás o něm stránka informuje a nástroj můžete kdykoli odpojit. Aplikace pro počítače přijímá stejná připojení, ale jen z vašeho vlastního počítače. Co takový nástroj předává svému poskytovateli AI, závisí na nástroji a na poskytovateli.',
  extensionSees:
    'Jakmile takový nástroj povolíte, čte, aniž by se vás znovu ptal. Patří k tomu dva seznamy. Otevřené karty v GladOffice: název a typ každé z nich, zda obsahuje neuložené změny, do kterých formátů ji lze uložit a co se v ní přehrává. Nedávné soubory: název, typ, velikost a datum poslední změny každého z nich, zda jste ho označili hvězdičkou a zda je otevřený. Seznamy neobsahují nic z toho, co je v souborech.',
  extensionOpenCheck:
    'Program ve vašem počítači, který uvede soubor celou cestou, se může bez dotazu dozvědět, zda je tento soubor otevřený v GladOffice a má neuložené změny. Díky tomu vaši práci nepřepíše.',
  extensionLimitedUse:
    'Používání informací rozšířením GladOffice Bridge je v souladu se zásadami Chrome Web Store pro uživatelská data, včetně požadavků na omezené použití (Limited Use).',
  desktopHeading: 'Aplikace pro počítače a mobilní zařízení, příkazový řádek',
  desktopText:
    'Počítačové a mobilní aplikace ani nástroj příkazového řádku neshromažďují žádné údaje. V aplikacích funguje AI podle popisu výše, jen požadavky odcházejí z aplikace místo z prohlížeče a klíče, které se rozhodnete uložit, se ukládají v zabezpečeném úložišti systému. Počítačová aplikace přibližně jednou za den zjišťuje na GitHubu, kde vycházejí její nové verze, zda je k dispozici aktualizace. Kromě čísla verze neodesílá žádný identifikátor. V části Aktualizace a úložiště můžete zapnout upozornění před kontrolou nebo kontrolu úplně vypnout. Nástroj příkazového řádku stahuje pouze obrázky, jejichž adresu mu zadáte, a šablony, hudbu, obrázky a soubory pro rozpoznávání textu z našich vlastních webů, když je nějaký příkaz potřebuje; jeho příkaz verify-site navíc čte web, který uvedete, a seznam vydání na GitHubu. Jeho příkazy publish a content se po spuštění připojují ke službě Cloudflare nebo GitHub s vaším přístupovým tokenem, aby publikovaly web nebo četly a ukládaly jeho články.',
  changesHeading: 'Změny',
  changesText: 'Když se tato stránka změní, aktualizujeme datum na jejím konci.',
  questionsHeading: 'Návrhy a dotazy',
  questionsText:
    'Návrhy a dotazy uvítáme ve formě hlášení a diskusí na platformě GitHub ({github}) nebo e-mailem na adrese {email}.',
  updated: 'Poslední aktualizace: {date}',
} satisfies SiteStrings
