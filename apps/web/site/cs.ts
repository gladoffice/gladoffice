// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: 'Otevřít GladOffice',
  navAbout: 'O aplikaci',
  navPrivacy: 'Soukromí',
  navLicenses: 'Licence',
  navStyles: 'Styly',
  opensInNewTab: 'otevře se na nové kartě',

  // Not found (404.html)
  notFoundTitle: 'Stránka nenalezena',
  notFoundText: 'Na této adrese nic není. Odkaz může být zastaralý nebo chybně zadaný.',

  // About
  aboutTitle: 'O aplikaci GladOffice',
  aboutDescription:
    'GladOffice je bezplatný kancelářský balík, který běží ve vašem prohlížeči bez účtu. Vaše soubory zůstávají ve vašem zařízení.',
  aboutIntro: 'GladOffice je bezplatný kancelářský balík, který běží ve vašem prohlížeči.',
  aboutApps:
    'Nabízí dokumenty, tabulky, prezentace, PDF, design, makety webů a aplikací a kód a text.',
  aboutNoAccount: 'Bez nutnosti účtu.',
  aboutOffline: 'Funguje offline.',
  aboutLocal: 'Vaše soubory zůstávají ve vašem zařízení.',
  aboutFormats: 'Otevírá a ukládá soubory ve formátech Word, Excel, PowerPoint a PDF.',
  aboutAi: 'Volitelná AI s vaším vlastním poskytovatelem.',
  versionHeading: 'Verze',
  version: 'Verze {version}',
  licensesPointer: 'Zdrojový kód, licence a oprávnění: {licenses}.',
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
    'GladOffice má otevřený zdrojový kód pod licencí Apache-2.0: {license}. Zdrojový kód: {github}. Komponenty třetích stran si zachovávají vlastní licence.',
  ownershipHeading: 'Vaše soubory jsou vaše',
  ownershipText:
    'Dokumenty a další díla, která vytváříte, jsou vaše. Nenárokujeme si na ně žádná práva.',
  permissionHeading: 'Dodatečné oprávnění vedle licence Apache-2.0',
  permissionText:
    'Nad rámec licence MIT lze dokumenty, snímky, weby, videa, hudbu a další díla, která vytvoříte pomocí šablon, obrázků, ikon, hudby a zvuků GladOffice, používat k jakémukoli účelu, včetně komerčního využití, bez uvedení autora a bez přiložení jakéhokoli licenčního oznámení.',
  permissionScope:
    'Toto oprávnění se týká vašich děl. Písma a komponenty třetích stran si zachovávají vlastní licence.',
  templatesHeading: 'Šablony',
  templatesText: 'Šablony GladOffice vytvářejí jeho přispěvatelé s pomocí AI.',
  templatesGallery:
    'Šablony webů z kolekce TheGallery jsou upraveny podle projektu TheGallery od autora Kyle Provost (licence MIT, autorská práva 2026 Kyle Provost), vytvořeného rovněž s pomocí AI. Všechny šablony jsou pod licencí MIT a na díla, která s nimi vytvoříte, se vztahuje výše uvedené dodatečné oprávnění.',
  picturesHeading: 'Obrázky',
  picturesText:
    'Obrázky GladOffice vytvářejí jeho přispěvatelé s pomocí AI a uvolňují je jako volná díla podle CC0 1.0 Universal.',
  picturesGallery:
    'Obrázky v šablonách webů TheGallery pocházejí z vlastního kódu těchto webů a jsou pod licencí MIT: TheGallery, autorská práva 2026 Kyle Provost. Děkujeme. Úplné autorské údaje a licence jsou v dokumentu {notice}.',
  iconsHeading: 'Ikony',
  iconsText:
    'Phosphor Icons je knihovna ikon třetí strany pod licencí MIT. Úplné znění její licence je v dokumentu {notices}.',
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
    'Zvuk ve vašem prohlížeči vytváří syntezátor GladOffice (kód pod licencí Apache-2.0). Zvuky nástrojů jsou soubory parametrů tohoto syntezátoru, součást softwaru pod licencí Apache-2.0, vyladěné podle nahrávek pod CC0 nebo nahrávek představujících volná díla; tyto nahrávky nejsou součástí distribuce. Zdroje jsou v dokumentech {notice} a {assets}.',
  musicEffects:
    'Zvukové efekty vytváří syntezátor z parametrů syntézy definovaných v kódu (MIT). Některé z těchto parametrů byly odvozeny analýzou referenčních nahrávek, které nejsou součástí distribuce; viz „Sound effects analysed from recordings“ v dokumentu {assets}.',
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
  builtOnPdf: 'PDFium, PDF.js, pdf-lib, Tesseract a QuickJS (PDF);',
  builtOnCode: 'CodeMirror, marked, KaTeX a Mermaid (Code & Text);',
  builtOnMusic: 'VexFlow a tonal (Music);',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz a Mediabunny (rozvržení, písma a video).',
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
    'Žádné soubory cookie ani podobné údaje odesílané na server. To, co GladOffice uchovává ve vašem prohlížeči (nastavení, jako je jazyk a motiv, nedávné soubory, kopie pro obnovu), slouží pouze k fungování aplikace: zůstává ve vašem prohlížeči, nikdy se nesynchronizuje mezi zařízeními a smaže se, když vymažete data prohlížeče pro tento web. Samotný web je statický; aplikace běží místně ve vašem prohlížeči.',
  noneFonts:
    'Žádná externí písma. Všechna písma jsou hostována na naší vlastní doméně; nepoužíváme Google Fonts ani žádnou jinou službu poskytující písma.',
  noneResources:
    'Žádné externí zdroje. Šablony a další soubory jsou hostovány na naší vlastní doméně; nepoužíváme přímé načítání obsahu z jiných webů ani jejich obsah nevkládáme.',
  documentsHeading: 'Vaše dokumenty',
  documentsText:
    'Dokumenty, které otevíráte, vytváříte a upravujete, nikdy neopustí vaše zařízení. Seznam nedávných souborů a kopie pro obnovu, které chrání neuloženou práci, se uchovávají v úložišti vašeho prohlížeče (IndexedDB). Mezipaměť pro práci offline obsahuje pouze aplikaci, šablony a písma, nikdy vaše dokumenty.',
  aiHeading: 'AI',
  aiText:
    'AI je ve výchozím nastavení vypnutá. Teprve když nastavíte svého vlastního poskytovatele AI a stisknete Odeslat, odešle se obsah přímo z vašeho prohlížeče tomuto poskytovateli podle jeho zásad ochrany soukromí. Mezi nimi není žádný náš server a vaše klíče zůstávají ve vašem zařízení.',
  externalHeading: 'Externí obsah v dokumentech',
  externalText:
    'Obrázky z jiných webů, na které dokument odkazuje, se nenačítají: GladOffice místo nich zobrazí zástupný symbol nebo odkaz, takže při otevření dokumentu nikdy nedojde ke kontaktování jiného webu.',
  logsHeading: 'Protokoly serveru',
  logsText:
    'Web tvoří statické stránky hostované u Cloudflare; neprovozujeme vlastní server a neuchováváme protokoly přístupu. Za účelem doručování stránek a blokování útoků zpracovává Cloudflare technické údaje o každé návštěvě (například IP adresu a údaje o prohlížeči a v případě potřeby také bezpečnostní soubor cookie) podle {cloudflarePolicy}, nikoli pod naší kontrolou. Vypnuli jsme všechny volitelné statistické funkce Cloudflare (například Web Analytics a přehledy výkonu prohlížeče) a naše stránky neobsahují žádný analytický skript jakéhokoli druhu; ovládací panel zobrazuje pouze souhrnné počty, které platforma standardně poskytuje, nikdy jednotlivé návštěvníky.',
  cloudflarePolicy: 'vlastních zásad ochrany soukromí',
  logsOtherSites:
    'Naše další weby pod gladoffice.com (weby se šablonami, tmpl…; weby s písmy, font…; weby s obrázky, img…) a soubory převodníku dokumentů jsou hostovány stejným způsobem.',
  extensionHeading: 'Rozšíření prohlížeče a nástroje AI ve vašem počítači',
  extensionText:
    'Rozšíření GladOffice pro prohlížeč je volitelné. Funguje pouze na gladoffice.com, žádá o jediné oprávnění (komunikovat s programem ve vašem počítači), nic neshromažďuje a nic neposílá na internet. Pouze předává zprávy mezi stránkou GladOffice a nástrojem příkazového řádku GladOffice ve vašem počítači, jehož prostřednictvím může nástroj AI, který sami spouštíte, číst a upravovat dokumenty otevřené na stránce. Nic se nepřipojí, dokud to na stránce nepovolíte; dokud je nástroj připojený, stránka o tom informuje a kdykoli se můžete odpojit. Aplikace pro počítače přijímá stejná připojení, pouze z vašeho vlastního počítače. To, co takový nástroj dále odesílá svému poskytovateli AI, závisí na daném nástroji a poskytovateli.',
  desktopHeading: 'Aplikace pro počítače a mobilní zařízení, příkazový řádek',
  desktopText:
    'Aplikace pro počítače a mobilní zařízení ani nástroj příkazového řádku nic neshromažďují. V aplikacích funguje AI tak, jak je popsáno výše, s tím rozdílem, že požadavky se odesílají z aplikace namísto prohlížeče a klíče, které se rozhodnete uložit, se uchovávají v zabezpečeném úložišti systému. Nástroj příkazového řádku sám nevytváří žádné síťové požadavky.',
  changesHeading: 'Změny',
  changesText: 'Když se tato stránka změní, aktualizujeme datum na jejím konci.',
  questionsHeading: 'Návrhy a dotazy',
  questionsText:
    'Návrhy a dotazy uvítáme ve formě hlášení a diskusí na platformě GitHub ({github}) nebo e-mailem na adrese {email}.',
  updated: 'Poslední aktualizace: {date}',
} satisfies SiteStrings
