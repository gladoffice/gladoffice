// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: '{brand} openen',
  navAbout: 'Over',
  navPrivacy: 'Privacy',
  navLicenses: 'Licenties',
  navStyles: 'Stijlen',
  navHelp: 'Help',
  navDocs: 'Documentatie',
  opensInNewTab: 'opent in een nieuw tabblad',

  // Not found (404.html)
  notFoundTitle: 'Pagina niet gevonden',
  notFoundText: 'Er staat niets op dit adres. De link is mogelijk verouderd of verkeerd getypt.',

  // About
  aboutTitle: 'Over {brand}',
  aboutDescription:
    'Wat deze app is en doet, welke versie online staat, waar de broncode en licenties te vinden zijn en hoe je contact met ons opneemt.',
  aboutIntro: '{brand} is een gratis opensourcekantoorpakket voor je browser en desktop.',
  aboutApps:
    'Het biedt editors voor documenten, spreadsheets, presentaties, PDF, ontwerpen, mock-ups van websites en apps, video, afbeeldingen, vectortekeningen, muziek, audio, code en tekst.',
  aboutNoAccount: 'Geen account nodig. Je wordt niet gevolgd.',
  aboutOffline: 'Werkt offline.',
  aboutLocal: 'Je bestanden blijven op je apparaat.',
  aboutFormats: 'Opent en slaat bestanden in de indelingen Word, Excel, PowerPoint en PDF op.',
  aboutAi:
    'AI is optioneel en werkt met je eigen aanbieder. Tekstherkenning, het verwijderen van achtergronden en objecten en het omzetten van tekst in spraak gebeuren op je apparaat.',
  versionHeading: 'Versie',
  version: 'Versie {version}',
  licensesPointer: 'Broncode, licenties en toestemmingen: {licenses}.',
  footerLicence: 'Tekst {text} · Afbeeldingen {pictures} · Code {code}',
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
    'GladOffice is opensourcesoftware onder de Apache License 2.0 ({license}). De broncode vind je op {github}. Componenten van derden behouden hun eigen licenties.',
  ownershipHeading: 'Je bestanden zijn van jou',
  ownershipText:
    'De documenten en andere werken die je maakt, zijn van jou. Wij claimen er geen rechten op.',
  permissionHeading: 'Aanvullende toestemming voor je werken',
  permissionText:
    'Daarnaast mogen documenten, dia’s, sites, video’s, muziek en andere werken die je maakt met de sjablonen, afbeeldingen, pictogrammen, muziek en geluiden van GladOffice voor elk doel worden gebruikt, ook commercieel, zonder naamsvermelding en zonder licentiekennisgeving.',
  permissionScope:
    'Deze toestemming gaat over jouw werken. Lettertypen en componenten van derden behouden hun eigen licenties.',
  templatesHeading: 'Sjablonen',
  templatesText: 'De sjablonen van GladOffice worden door de bijdragers gemaakt met hulp van AI.',
  websiteTextHeading: 'Websiteteksten en prompts',
  websiteText:
    'Teksten die alleen op de websites van GladOffice staan, namelijk de stijlbeschrijvingen op de site Stijlen en de artikelen op de helpsite, vallen onder {ccBySa}. Teksten die ook bij de app of het opdrachtregelprogramma worden geleverd, zoals de AI-handleidingen en de ingebouwde help, vallen net als de code onder de Apache-licentie 2.0.',
  promptsText:
    'De prompts die je op de stijlensite en in de app kunt kopiëren, zijn onder {cc0} in het publieke domein gebracht.',
  promptsCheck:
    'Controleer het resultaat van een AI-prompt voordat je het gebruikt. Kijk daarbij ook of het inbreuk maakt op de rechten van anderen.',
  picturesHeading: 'Afbeeldingen',
  picturesText:
    'De afbeeldingen van GladOffice worden door de bijdragers gemaakt met hulp van AI en onder CC0 1.0 Universal in het publieke domein gebracht.',
  illustrationsText:
    'Een deel van de personages in de bibliotheek met SVG-assets bestaat uit tekeningen uit vier sets die onder CC0 1.0 in het publieke domein zijn gebracht. Het gaat om Humaaans en Open Peeps van Pablo Stanley en om Toon Characters 1 en Shape Characters van Kenney. Dank aan de makers. Voor GladOffice zijn de tekeningen opnieuw in losse onderdelen geknipt en voorzien van een animatieskelet. De figuren uit Open Peeps zijn ingekleurd met het officiële kleurenpalet van die set. De bron van elke tekening staat vermeld in {assets}.',
  iconsHeading: 'Pictogrammen',
  iconLibrariesText:
    'De pictogrammen komen uit pictogrambibliotheken van derden: Phosphor Icons, Octicons en Fluent UI System Icons onder de MIT-licentie, en Lucide onder de ISC-licentie. De volledige licenties staan in {notices}.',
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
    'De synthesizer van GladOffice genereert geluid in je browser (code onder Apache-2.0). Instrumentgeluiden worden opgeslagen als parameterbestanden van die synthesizer en maken deel uit van de software onder Apache-2.0. De parameters zijn afgestemd op opnamen onder CC0 of uit het publieke domein. Die opnamen worden niet meegeleverd. De bronnen staan in {notice} en {assets}.',
  musicEffects:
    'De synthesizer genereert geluidseffecten op basis van syntheseparameters die in de code zijn vastgelegd (Apache-2.0). Sommige van deze parameters zijn afgeleid door referentieopnamen te analyseren. Die opnamen worden niet meegeleverd. Zie “Sound effects analysed from recordings” in {assets}.',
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
  builtOnPdf:
    'PDFium, PDF.js, pdf-lib, Tesseract en QuickJS (PDF; Tesseract herkent ook tekst in afbeeldingen);',
  builtOnCode: 'CodeMirror, marked, KaTeX en Mermaid (Code & Text);',
  builtOnMusic: 'VexFlow en tonal (Music);',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz en Mediabunny (lay-out, lettertypen en video).',
  builtOn3d: 'three.js (3D-modellen en 3D-scènes).',
  builtOnPictures:
    'ONNX Runtime, U²-Net (achtergronden van afbeeldingen verwijderen) en MI-GAN (objecten en oneffenheden verwijderen; dit model is getraind op de Places2-dataset, die de makers ervan beschikbaar stellen voor academisch onderzoek en onderwijs);',
  builtOnUpscale:
    'Real-ESRGAN (voor het vergroten van afbeeldingen; de makers hebben het model getraind met de beeldverzamelingen DF2K en OST. DIV2K, onderdeel van DF2K, is ‘uitsluitend beschikbaar gesteld voor academisch onderzoek’);',
  builtOnSpeech:
    'Kokoro, CMUdict, jieba en pypinyin (offline tekst-naar-spraak; de trainingsdata van de Chinese stemmen van Kokoro is in licentie verkregen van LongMaoData).',
  builtOnSpeechToText: 'Whisper, Silero VAD en OpenCC (offline spraak-naar-tekst);',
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
    'Er worden geen cookies of vergelijkbare gegevens naar een server gestuurd. GladOffice bewaart alleen gegevens in je browser om de app te laten werken: je instellingen (zoals taal, thema en de naam die je opgeeft voor opmerkingen), de lijst met recente bestanden en herstelkopieën. Die gegevens blijven in je browser, worden nooit tussen apparaten gesynchroniseerd en worden verwijderd als je de browsergegevens voor deze site wist. In Instellingen kun je je instellingen naar een bestand exporteren, desgewenst met de documenten die in je browser zijn opgeslagen. Je kunt ze later weer importeren. Het bestand blijft waar je het opslaat en sleutels van AI-aanbieders worden nooit geëxporteerd. De site zelf is statisch; de app draait lokaal in je browser.',
  noneFonts:
    'Geen externe lettertypen. Alle lettertypen worden op ons eigen domein gehost; we gebruiken geen Google Fonts of andere lettertypediensten.',
  noneResources:
    'Geen externe bronnen. Sjablonen en andere bestanden worden op ons eigen domein gehost; we gebruiken geen hotlinks naar inhoud van andere sites en sluiten die inhoud niet in.',
  documentsHeading: 'Je documenten',
  documentsText:
    'De documenten die je opent, maakt en bewerkt, verlaten je apparaat nooit. Naast wat naar een AI-aanbieder gaat (zie hieronder), zijn er drie uitzonderingen, en die start je allemaal zelf. Als een andere website een bestand naar GladOffice stuurt en je ermee instemt het te openen, wordt het bewerkte bestand bij het opslaan teruggestuurd naar die website. De Telefoonbediening van de desktop-app stuurt de dia’s en je sprekersnotities zonder versleuteling via het lokale netwerk naar de telefoon. Als je een website publiceert, gaan de bestanden ervan naar de dienst die je hebt gekozen (zie hieronder).De lijst met recente bestanden en de herstelkopieën die niet-opgeslagen werk beschermen, worden bewaard in de opslagruimte van je browser (IndexedDB). De offlinecache bevat alleen de app en de bestanden die de app van onze eigen sites downloadt (sjablonen, afbeeldingen, muziek en lettertypen, en na gebruik ook de converter, gegevens voor tekstherkenning, AI-modellen en stemmen), nooit je documenten.',
  aiHeading: 'AI',
  aiText:
    'AI staat standaard uit. Nadat je je eigen AI-aanbieder hebt ingesteld, gaat inhoud rechtstreeks van je browser naar die aanbieder, en alleen als je op ‘Verzenden’ drukt of een AI-opdracht start, zoals ‘Document vertalen’, ‘Spelling controleren’ of ‘Afbeelding genereren’. ‘Verbinding testen’ en ‘Deze instellingen gebruiken’ sturen een korte test. Er zit geen server van ons tussen en je sleutels blijven op je apparaat. Voor tekstherkenning, spraakherkenning, achtergronden verwijderen, objecten verwijderen met AI, Slim vergroten en verbeteren, Slimme ruisonderdrukking en tekst naar spraak heb je geen aanbieder nodig: deze functies draaien op je apparaat, met modellen en gegevens die bij het eerste gebruik van onze eigen site worden gedownload, en alles wat ze verwerken, blijft op je apparaat.',
  externalHeading: 'Externe inhoud in documenten',
  externalText:
    'Afbeeldingen waarnaar een document verwijst en die op andere sites staan, worden niet geladen. GladOffice toont in plaats daarvan een tijdelijke aanduiding of een link. Als je een document opent, wordt dus nooit verbinding gemaakt met een andere site. Ingesloten inhoud die je zelf toevoegt in Design, Website & App en Slides, zoals een video of kaart, wordt pas van de bronsite geladen nadat je op Voorbeeld drukt. Een geëxporteerde site laadt die inhoud zoals gebruikelijk. Als je een document met een tijdstempel ondertekent, gaat alleen een vingerafdruk van de handtekening naar de tijdstempelserver die je opgeeft.',
  publishHeading: 'Een website publiceren',
  publishText:
    'Als je op ‘Publiceren’ drukt, stuurt GladOffice de bestanden van de website en je toegangstoken of aanmelding rechtstreeks van je apparaat naar de dienst die je hebt gekozen, Cloudflare of GitHub, en naar niemand anders. Als je op ‘Aanmelden’ drukt, of de artikelen van een gepubliceerde website opent of opslaat, communiceert GladOffice eveneens rechtstreeks met die dienst. Verder wordt er niets verzonden voordat je op ‘Publiceren’ drukt. Iedereen kan de gepubliceerde site openen, en iedereen kan de bestanden van een openbare repository zien.',
  publishToken:
    'Het token of de aanmelding maakt nooit deel uit van een document of een back-up van je instellingen. In de desktopapp wordt het bewaard in de sleutelhanger van je systeem of, als die er niet is, alleen tot je de app sluit; de opdrachtregel bewaart zijn aanmelding in een bestand dat alleen jij kunt lezen. In de webapp, die alleen op GitHub publiceert, blijft het token in het geheugen tot je de pagina sluit of opnieuw laadt of, als je ervoor kiest het te onthouden, onversleuteld in deze browser tot je de sitegegevens wist. Met ‘Token vergeten’ of ‘Afmelden’ verwijder je het op elk moment.',
  publishKept:
    'Het document onthoudt waar de website staat: bij Cloudflare het account, de naam en het adres, bij GitHub de repository, de branch en de map. In de repository staan ook de interne id van het document en een lijst met de bestanden van de website.',
  logsHeading: 'Serverlogboeken',
  logsText:
    'De site bestaat uit statische pagina’s die bij Cloudflare worden gehost; we beheren geen eigen server en houden geen toegangslogboeken bij. Om pagina’s te leveren en aanvallen te blokkeren, verwerkt Cloudflare technische gegevens van elk bezoek (zoals het IP-adres en browsergegevens, en zo nodig een beveiligingscookie) volgens {cloudflarePolicy}, buiten onze controle. We hebben elke optionele statistiekfunctie van Cloudflare uitgeschakeld (zoals Web Analytics en inzichten in browserprestaties), en onze pagina’s bevatten geen enkel analysescript; het dashboard toont alleen de ingebouwde totaalcijfers van het platform, nooit individuele bezoekers.',
  cloudflarePolicy: 'zijn eigen privacybeleid',
  logsOtherSites:
    'Onze andere sites onder gladoffice.com (de sjabloonsites, tmpl…; de lettertypesites, font…; de afbeeldingssites, img…; de afbeeldingen van de stijlensite, thumb… en preview…; en de pakketopslag van de desktopapp, apt…) en de bestanden van de documentconverter worden op dezelfde manier gehost.',
  extensionHeading: 'Browserextensie en AI-tools op je computer',
  extensionText:
    'De browserextensie van GladOffice is optioneel. Ze werkt alleen op gladoffice.com en vraagt twee machtigingen: om met een programma op je computer te communiceren en om haar eigen instellingen op te slaan. De extensie verzamelt niets en verstuurt niets naar internet. Ze geeft alleen berichten door tussen de GladOffice-pagina en het opdrachtregelprogramma van GladOffice op je computer. Via dat programma kan een AI-tool die je zelf uitvoert de documenten lezen en bewerken die op de pagina openstaan. Er wordt pas verbinding gemaakt als je daar op de pagina toestemming voor geeft. Zolang een tool verbonden is, zie je dat op de pagina. Je kunt de verbinding op elk moment verbreken. De desktopapp accepteert dezelfde verbindingen, maar alleen vanaf je eigen computer. Wat de AI-tool doorstuurt naar zijn AI-aanbieder, hangt af van die tool en de aanbieder.',
  extensionSees:
    'Als je zo’n tool eenmaal hebt toegestaan, leest die zonder het je opnieuw te vragen. Daar horen twee lijsten bij. Je geopende tabbladen in GladOffice: van elk de naam en het type, of er niet-opgeslagen wijzigingen zijn, in welke formaten het kan worden opgeslagen en wat er wordt afgespeeld. Je recente bestanden: van elk de naam, het type, de grootte en de datum van de laatste wijziging, of je het een ster hebt gegeven en of het geopend is. De lijsten bevatten niets van wat er in de bestanden staat.',
  extensionOpenCheck:
    'Een programma op je computer dat een bestand met het volledige pad noemt, kan zonder het je te vragen te weten komen of dat bestand in GladOffice geopend is en niet-opgeslagen wijzigingen heeft. Zo wordt voorkomen dat het je werk overschrijft.',
  extensionLimitedUse:
    'Het gebruik van informatie door GladOffice Bridge voldoet aan het beleid voor gebruikersgegevens van de Chrome Web Store, met inbegrip van de vereisten voor beperkt gebruik (Limited Use).',
  desktopHeading: 'Desktopapps, mobiele apps en opdrachtregel',
  desktopText:
    'De desktopapp, de mobiele apps en het opdrachtregelprogramma verzamelen geen gegevens. In de apps werkt AI zoals hierboven beschreven, behalve dat verzoeken vanuit de app in plaats van een browser worden verstuurd. Sleutels die je wilt laten onthouden, worden bewaard in de beveiligde opslag van het systeem. De desktopapp controleert ongeveer eens per dag op GitHub, waar de versies worden gepubliceerd, of er een nieuwe versie is. Daarbij stuurt de app geen ander identificatiegegeven dan het versienummer. In Updates en opslag kun je ervoor kiezen eerst een melding te krijgen of helemaal niet op updates te controleren. Het opdrachtregelprogramma downloadt alleen afbeeldingen waarvan je het programma het adres geeft, en sjablonen, muziek, afbeeldingen en bestanden voor tekstherkenning van onze eigen sites wanneer een opdracht die nodig heeft; de opdracht verify-site leest ook de site die je noemt en de lijst met releases op GitHub. De opdrachten publish en content maken, wanneer je ze uitvoert, met je toegangstoken verbinding met Cloudflare of GitHub om een website te publiceren of de artikelen ervan te lezen en op te slaan.',
  changesHeading: 'Wijzigingen',
  changesText: 'Wanneer deze pagina verandert, werken we de datum onderaan bij.',
  questionsHeading: 'Suggesties en vragen',
  questionsText:
    'Suggesties en vragen zijn welkom als issues en discussies op GitHub ({github}) of per e-mail aan {email}.',
  updated: 'Laatst bijgewerkt: {date}',
} satisfies SiteStrings
