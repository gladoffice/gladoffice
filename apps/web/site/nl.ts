// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: 'GladOffice openen',
  navAbout: 'Over',
  navPrivacy: 'Privacy',
  navLicenses: 'Licenties',
  navStyles: 'Stijlen',
  opensInNewTab: 'opent in een nieuw tabblad',

  // Not found (404.html)
  notFoundTitle: 'Pagina niet gevonden',
  notFoundText: 'Er staat niets op dit adres. De link is mogelijk verouderd of verkeerd getypt.',

  // About
  aboutTitle: 'Over GladOffice',
  aboutDescription:
    'GladOffice is een gratis kantoorpakket dat in je browser werkt, zonder account. Je bestanden blijven op je apparaat.',
  aboutIntro: 'GladOffice is een gratis kantoorpakket dat in je browser werkt.',
  aboutApps:
    'Het biedt documenten, spreadsheets, presentaties, PDF, ontwerp, mock-ups van websites en apps, en code en tekst.',
  aboutNoAccount: 'Geen account nodig.',
  aboutOffline: 'Werkt offline.',
  aboutLocal: 'Je bestanden blijven op je apparaat.',
  aboutFormats: 'Opent en slaat bestanden in de indelingen Word, Excel, PowerPoint en PDF op.',
  aboutAi: 'Optionele AI met je eigen aanbieder.',
  versionHeading: 'Versie',
  version: 'Versie {version}',
  licensesPointer: 'Broncode, licenties en toestemmingen: {licenses}.',
  connectorPointer:
    'AI-tools op je computer, zoals Claude Code of Codex, kunnen via de {connector} in GladOffice werken.',
  licenseLink: 'Licentie',
  thirdPartyNotices: 'Kennisgevingen van derden',
  noticeLink: 'Kennisgeving',
  converterText:
    'De optionele converter opent en slaat oudere bestanden van Office en OpenDocument (doc, xls, ppt, odt, ods, odp en rtf) op met LibreOffice, dat voor WebAssembly is gebouwd en onder de Mozilla Public License 2.0 valt. De broncode ervan: {libreoffice}. Onze wijzigingen eraan en de scripts waarmee het wordt gebouwd: {buildScripts}.',
  contactHeading: 'Contact',
  contactText: 'Vragen en suggesties zijn welkom via {email}.',
  privacyPointer: 'Hoe GladOffice met je gegevens omgaat: {privacy}.',

  // Licences & credits
  licensesTitle: 'Licenties en naamsvermeldingen',
  licensesDescription:
    'Licenties, toestemmingen en naamsvermeldingen voor GladOffice, de gebruikte bibliotheken en de werken die je ermee maakt.',
  openSourceHeading: 'Open source',
  openSourceText:
    'GladOffice is opensourcesoftware onder de licentie Apache-2.0: {license}. Broncode: {github}. Componenten van derden behouden hun eigen licenties.',
  ownershipHeading: 'Je bestanden zijn van jou',
  ownershipText:
    'De documenten en andere werken die je maakt, zijn van jou. Wij claimen er geen rechten op.',
  permissionHeading: 'Aanvullende toestemming naast de licentie Apache-2.0',
  permissionText:
    'Naast de licentie Apache-2.0 mogen documenten, dia’s, sites, video’s, muziek en andere werken die je maakt met de sjablonen, afbeeldingen, pictogrammen, muziek en geluiden van GladOffice voor elk doel worden gebruikt, ook commercieel, zonder naamsvermelding en zonder een licentiekennisgeving op te nemen.',
  permissionScope:
    'Deze toestemming gaat over jouw werken. Lettertypen en componenten van derden behouden hun eigen licenties.',
  templatesHeading: 'Sjablonen',
  templatesText: 'De sjablonen van GladOffice worden door de bijdragers gemaakt met hulp van AI.',
  templatesGallery:
    'De websitesjablonen uit de collectie TheGallery zijn bewerkingen van TheGallery van Kyle Provost (licentie MIT, copyright 2026 Kyle Provost), ook gemaakt met hulp van AI. Alle sjablonen vallen onder MIT, met de bovenstaande aanvullende toestemming voor de werken die je ermee maakt.',
  picturesHeading: 'Afbeeldingen',
  picturesText:
    'De afbeeldingen van GladOffice worden door de bijdragers gemaakt met hulp van AI en onder CC0 1.0 Universal in het publieke domein gebracht.',
  picturesGallery:
    'De afbeeldingen van de websitesjablonen van TheGallery zijn afkomstig uit de eigen code van de sites en vallen onder MIT: TheGallery, copyright 2026 Kyle Provost. Bedankt. De volledige naamsvermelding en licentie staan in {notice}.',
  iconsHeading: 'Pictogrammen',
  iconsText:
    'Phosphor Icons is een bibliotheek met pictogrammen van derden onder de licentie MIT. De volledige licentie staat in {notices}.',
  fontsHeading: 'Lettertypen',
  fontsText:
    'Alle lettertypefamilies in GladOffice vallen onder de SIL Open Font License (OFL) of Apache 2.0. Ze mogen in documenten worden ingesloten. Gereserveerde lettertypenamen en eventuele lokale naamswijzigingen zijn vastgelegd in {notice} en in de lettertypelicenties in {notices}. Lettertypebestanden onder OFL mogen niet afzonderlijk worden verkocht.',
  musicHeading: 'Muziek en geluiden',
  musicIntro:
    'De muziek en geluiden in GladOffice worden opgeslagen als partituren of als syntheseparameters in code, niet als opnamen.',
  musicScores:
    'Een bestand met de extensie .gladmusic bevat nootgegevens: noten, ritme en instrumentkeuze. De partituurbestanden van zowel de originele als de klassieke stukken vallen onder CC0 1.0 Universal; zie {scoreLicense}.',
  musicSources:
    'Klassieke partituren zijn afkomstig van gedrukte uitgaven uit het publieke domein en digitale coderingen onder CC0 of uit het publieke domein. Dank aan OpenScore, PDMX, Mutopia en de andere bronnen die in {notice} worden vermeld.',
  musicSynth:
    'Geluid wordt in je browser gegenereerd door de synthesizer van GladOffice (code onder Apache-2.0). Instrumentgeluiden zijn parameterbestanden van die synthesizer, onderdeel van de software onder Apache-2.0, afgestemd op opnamen onder CC0 of uit het publieke domein die niet worden meegeleverd. De bronnen staan in {notice} en {assets}.',
  musicEffects:
    'Geluidseffecten worden door de synthesizer gegenereerd op basis van syntheseparameters die in code zijn vastgelegd (MIT). Sommige van deze parameters zijn afgeleid door analyse van referentieopnamen, die niet worden meegeleverd; zie “Sound effects analysed from recordings” in {assets}.',
  musicExports:
    'Muziek en geluiden die je exporteert of in je presentaties opneemt, zijn jouw werken onder de bovenstaande aanvullende toestemming. Dit omvat MP3, WAV, FLAC, M4A, partituren in PDF/PNG/SVG en video’s.',
  builtOnHeading: 'Bouwstenen en broncode',
  builtOnIntro:
    'GladOffice gebruikt voornamelijk de volgende engines en bibliotheken van derden (naast andere):',
  builtOnSvelte: 'Svelte (vrijwel de hele interface, behalve Sheets);',
  builtOnText:
    'GenOffice van Mainfunc, Inc. (Genspark), Apache-2.0 (de documenteditor en de engines die bestanden met de extensies .docx, .xlsx en .pptx lezen, schrijven en converteren);',
  builtOnDocs: 'Tiptap en ProseMirror (Docs);',
  builtOnSheets: 'Univer, React, IronCalc en Calamine (Sheets);',
  builtOnPdf: 'PDFium, PDF.js, pdf-lib, Tesseract en QuickJS (PDF);',
  builtOnCode: 'CodeMirror, marked, KaTeX en Mermaid (Code & Text);',
  builtOnMusic: 'VexFlow en tonal (Music);',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz en Mediabunny (lay-out, lettertypen en video).',
  enginesText:
    'Hun licenties en naamsvermeldingen staan in {notices}; verdere dankbetuigingen staan in {notice}.',
  mtxText:
    'De decoder voor MicroType Express (MTX) valt onder MPL-2.0. De broncode staat in de repository op {mtx}.',
  trademarksHeading: 'Verklaring',
  trademarksText:
    'GladOffice is een onafhankelijk project. Het is niet gelieerd aan Microsoft, Adobe, Genspark of enig ander bedrijf of enige andere organisatie. Word, Excel, PowerPoint, PDF en andere genoemde namen zijn handelsmerken van hun respectieve eigenaren en worden alleen gebruikt om compatibiliteit met bestandsindelingen te beschrijven.',
  sourceStatementText:
    'Dit project heeft geen propriëtaire software met gesloten broncode gedisassembleerd of aan reverse-engineering onderworpen. Alle externe code en bibliotheken die het gebruikt zijn vrije opensourcesoftware, onder permissieve licenties (zoals MIT, Apache 2.0 en BSD) of licenties met zwakke copyleft (MPL 2.0); het gebruikt geen code onder licenties met sterke copyleft zoals GPL, AGPL of LGPL.',
  copyrightHeading: 'Zorgen over auteursrecht',
  copyrightText:
    'Als je zorgen hebt over auteursrecht, neem dan contact op via {email} en vermeld het betreffende onderdeel en de details, zodat we dit kunnen onderzoeken.',
  scoreLicenseLink: 'Partituurlicentie (CC0 1.0)',
  assetModificationsLink: 'Aanpassingen aan materiaal',

  // Connector (connector.html)
  connectorTitle: 'Connector voor GladOffice',
  connectorDescription:
    'Installeer de connector voor GladOffice, het kleine programma waarmee AI-tools op je computer met GladOffice kunnen werken.',
  connectorIntro:
    'AI-tools op je computer, zoals Claude Code, Codex of Cursor, werken met GladOffice via een klein programma op dezelfde computer: de connector voor GladOffice. Een webpagina of browserextensie kan dat programma niet zijn, dus je installeert het eenmalig, buiten de browser.',
  connectorInstallHeading: 'Installeren',
  connectorNode:
    'De connector heeft Node.js 22.12 of nieuwer nodig. Voer het commando voor je systeem uit in een terminal: het verbindt je browsers en je AI-tools in één stap.',
  connectorMacLinux: 'macOS en Linux',
  connectorWindows: 'Windows (PowerShell)',
  connectorDevelopers: 'Ontwikkelaars (npm)',
  connectorAfter:
    'Start daarna de AI-tools die al actief waren opnieuw, zodat ze de connector vinden, en selecteer Opnieuw proberen in de browserextensie van GladOffice.',
  connectorRemoveHeading: 'Verwijderen',
  connectorRemove: 'Voer het volgende uit om je browsers en AI-tools weer los te koppelen:',
  connectorReleases:
    'De installatiescripts maken deel uit van elke release van GladOffice ({releases}). Ze controleren of Node.js aanwezig is en voeren vervolgens het bovenstaande installatiecommando uit.',
  copy: 'Kopiëren',
  copied: 'Gekopieerd',

  // Privacy
  privacyTitle: 'Privacy',
  privacyDescription:
    'GladOffice verzamelt niets over je. Je documenten verlaten je apparaat nooit.',
  privacyIntro:
    'GladOffice werkt in je browser. We verzamelen niets over je en je documenten verlaten je apparaat nooit.',
  noneHeading: 'Wat we niet hebben',
  noneAnalytics: 'Geen analyses of statistieken van welke aard dan ook.',
  noneTracking: 'Geen advertenties en geen tracking door plug-ins voor sociale media.',
  noneAccounts: 'Geen accounts.',
  noneCookies:
    'Er worden geen cookies of vergelijkbare gegevens naar een server gestuurd. Wat GladOffice in je browser opslaat (instellingen zoals taal en thema, recente bestanden, herstelkopieën), is er alleen om de app te laten werken: het blijft in je browser, wordt nooit tussen apparaten gesynchroniseerd en wordt verwijderd wanneer je de browsergegevens voor deze site wist. De site zelf is statisch; de app werkt lokaal in je browser.',
  noneFonts:
    'Geen externe lettertypen. Alle lettertypen worden op ons eigen domein gehost; we gebruiken geen Google Fonts of andere lettertypediensten.',
  noneResources:
    'Geen externe bronnen. Sjablonen en andere bestanden worden op ons eigen domein gehost; we gebruiken geen hotlinks naar inhoud van andere sites en sluiten die inhoud niet in.',
  documentsHeading: 'Je documenten',
  documentsText:
    'De documenten die je opent, maakt en bewerkt, verlaten je apparaat nooit. De lijst met recente bestanden en de herstelkopieën die niet-opgeslagen werk beschermen, worden opgeslagen in de opslagruimte van je browser (IndexedDB). De offlinecache bevat alleen de app, sjablonen en lettertypen, nooit je documenten.',
  aiHeading: 'AI',
  aiText:
    'AI staat standaard uit. Pas nadat je je eigen AI-aanbieder hebt ingesteld en op Verzenden drukt, wordt inhoud rechtstreeks vanuit je browser naar die aanbieder gestuurd, volgens diens privacybeleid. Er zit geen server van ons tussen en je sleutels blijven op je apparaat.',
  externalHeading: 'Externe inhoud in documenten',
  externalText:
    'Afbeeldingen waarnaar een document verwijst en die op andere sites staan, worden niet geladen: GladOffice toont in plaats daarvan een plaatsaanduiding of een link, zodat het openen van een document nooit contact maakt met een andere site.',
  logsHeading: 'Serverlogboeken',
  logsText:
    'De site bestaat uit statische pagina’s die bij Cloudflare worden gehost; we beheren geen eigen server en houden geen toegangslogboeken bij. Om pagina’s te leveren en aanvallen te blokkeren, verwerkt Cloudflare technische gegevens van elk bezoek (zoals het IP-adres en browsergegevens, en zo nodig een beveiligingscookie) volgens {cloudflarePolicy}, buiten onze controle. We hebben elke optionele statistiekfunctie van Cloudflare uitgeschakeld (zoals Web Analytics en inzichten in browserprestaties), en onze pagina’s bevatten geen enkel analysescript; het dashboard toont alleen de ingebouwde totaalcijfers van het platform, nooit individuele bezoekers.',
  cloudflarePolicy: 'zijn eigen privacybeleid',
  logsOtherSites:
    'Onze andere sites onder gladoffice.com (de sjabloonsites, tmpl…; de lettertypesites, font…; de afbeeldingssites, img…) en de bestanden van de documentconverter worden op dezelfde manier gehost.',
  extensionHeading: 'Browserextensie en AI-tools op je computer',
  extensionText:
    'De browserextensie van GladOffice is optioneel. Deze werkt alleen op gladoffice.com, vraagt om één toestemming (om met een programma op je computer te communiceren), verzamelt niets en verstuurt niets naar internet. De extensie geeft alleen berichten door tussen de pagina van GladOffice en het opdrachtregelprogramma van GladOffice op je computer, waarmee een AI-tool die je zelf uitvoert de documenten die op de pagina geopend zijn kan lezen en bewerken. Er wordt pas verbinding gemaakt wanneer je dat op de pagina toestaat; zolang een tool verbonden is, geeft de pagina dat aan, en je kunt de verbinding op elk moment verbreken. De desktopapp accepteert dezelfde verbindingen, alleen vanaf je eigen computer. Wat zo’n tool doorstuurt naar zijn AI-aanbieder, is aan die tool en die aanbieder.',
  desktopHeading: 'Desktopapps, mobiele apps en opdrachtregel',
  desktopText:
    'De desktopapps, mobiele apps en het opdrachtregelprogramma verzamelen niets. In de apps werkt AI zoals hierboven beschreven, behalve dat verzoeken vanuit de app worden verstuurd in plaats van vanuit een browser, en sleutels die je wilt laten onthouden in de beveiligde opslag van het systeem worden opgeslagen. Het opdrachtregelprogramma doet uit zichzelf geen netwerkverzoeken.',
  changesHeading: 'Wijzigingen',
  changesText: 'Wanneer deze pagina verandert, werken we de datum onderaan bij.',
  questionsHeading: 'Suggesties en vragen',
  questionsText:
    'Suggesties en vragen zijn welkom als issues en discussies op GitHub ({github}) of per e-mail aan {email}.',
  updated: 'Laatst bijgewerkt: {date}',
} satisfies SiteStrings
