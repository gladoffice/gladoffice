// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: '{brand} öffnen',
  navAbout: 'Über',
  navPrivacy: 'Datenschutz',
  navLicenses: 'Lizenzen',
  navStyles: 'Stile',
  navHelp: 'Hilfe',
  navDocs: 'Entwicklerdokumentation',
  opensInNewTab: 'öffnet sich in einem neuen Tab',

  // Not found (404.html)
  notFoundTitle: 'Seite nicht gefunden',
  notFoundText:
    'Unter dieser Adresse gibt es keinen Inhalt. Der Link ist möglicherweise veraltet oder falsch eingegeben.',

  // About
  aboutTitle: 'Über {brand}',
  aboutDescription:
    'Was diese App ist und was sie kann, welche Version online ist, wo Quellcode und Lizenzen zu finden sind und wie Sie uns erreichen.',
  aboutIntro: '{brand} ist eine kostenlose, quelloffene Office-Suite für Browser und Desktop.',
  aboutApps:
    'Sie können Dokumente, Tabellen, Präsentationen, PDFs, Designs, Entwürfe für Websites und Apps, Videos, Bilder, Vektorgrafiken, Musik, Audio, Code und Text bearbeiten.',
  aboutNoAccount: 'Kein Konto erforderlich, kein Tracking.',
  aboutOffline: 'Funktioniert offline.',
  aboutLocal: 'Ihre Dateien bleiben auf Ihrem Gerät.',
  aboutFormats: 'Öffnet und speichert Word-, Excel-, PowerPoint- und PDF-Dateien.',
  aboutAi:
    'KI ist optional und nutzt Ihren eigenen Anbieter. Texterkennung, Hintergrundentfernung, Objektentfernung und Sprachausgabe laufen auf Ihrem Gerät.',
  versionHeading: 'Version',
  version: 'Version {version}',
  licensesPointer: 'Quellcode, Lizenzen und Nutzungsrechte: {licenses}.',
  footerLicence: 'Text {text} · Bilder {pictures} · Code {code}',
  connectorPointer:
    'KI-Tools auf Ihrem Computer wie Claude Code oder Codex können über den {connector} in GladOffice arbeiten.',
  licenseLink: 'Lizenz',
  thirdPartyNotices: 'Drittanbieterhinweise',
  noticeLink: 'Hinweise',
  converterText:
    'Der optionale Konverter öffnet und speichert ältere Office- und OpenDocument-Dateien (doc, xls, ppt, odt, ods, odp und rtf) mithilfe von LibreOffice, das für WebAssembly kompiliert wurde und unter der Mozilla Public License 2.0 steht. Sein Quellcode: {libreoffice}. Unsere Änderungen daran und die Skripte zum Kompilieren: {buildScripts}.',
  contactHeading: 'Kontakt',
  contactText: 'Fragen und Anregungen sind unter {email} willkommen.',
  privacyPointer: 'So geht GladOffice mit Ihren Daten um: {privacy}.',

  // Licences & credits
  licensesTitle: 'Lizenzen & Danksagungen',
  licensesDescription:
    'Lizenzen, Nutzungsrechte und Danksagungen für GladOffice, seine Bibliotheken und die Werke, die Sie damit erstellen.',
  openSourceHeading: 'Open Source',
  openSourceText:
    'GladOffice ist quelloffen und steht unter der Apache License 2.0 ({license}). Den Quellcode finden Sie unter {github}. Komponenten von Drittanbietern behalten ihre eigenen Lizenzen.',
  ownershipHeading: 'Ihre Dateien gehören Ihnen',
  ownershipText:
    'Die Dokumente und anderen Werke, die Sie erstellen, gehören Ihnen. Wir beanspruchen keinerlei Rechte daran.',
  permissionHeading: 'Zusätzliche Erlaubnis für Ihre Werke',
  permissionText:
    'Darüber hinaus dürfen Dokumente, Folien, Websites, Videos, Musik und andere Werke, die Sie mit den Vorlagen, Bildern, Symbolen, der Musik und den Klängen von GladOffice erstellen, für jeden Zweck genutzt werden, auch kommerziell, ohne Namensnennung und ohne Lizenzhinweis.',
  permissionScope:
    'Diese Erlaubnis betrifft Ihre Werke. Schriftarten und Komponenten von Drittanbietern behalten ihre eigenen Lizenzen.',
  templatesHeading: 'Vorlagen',
  templatesText:
    'Die Vorlagen von GladOffice werden von Mitwirkenden mit KI-Unterstützung erstellt.',
  websiteTextHeading: 'Website-Texte und KI-Anweisungen',
  websiteText:
    'Texte, die nur auf den Websites von GladOffice erscheinen, also die Stilbeschreibungen auf der Website „Stile“ und die Artikel auf der Hilfeseite, stehen unter {ccBySa}. Texte, die auch mit der App oder dem Kommandozeilenwerkzeug ausgeliefert werden, etwa die KI-Leitfäden und die integrierte Hilfe, stehen wie der Code unter der Apache-Lizenz 2.0.',
  promptsText:
    'Die KI-Anweisungen, die Sie auf der Stil-Website und in der App kopieren können, sind unter {cc0} der Gemeinfreiheit gewidmet.',
  promptsCheck:
    'Kontrollieren Sie vor der Verwendung, was die KI aus einer Anweisung erstellt hat. Prüfen Sie dabei auch, ob das Ergebnis die Rechte anderer verletzt.',
  picturesHeading: 'Bilder',
  picturesText:
    'Die Bilder von GladOffice werden von Mitwirkenden mit KI-Unterstützung erstellt und unter CC0 1.0 Universal der Gemeinfreiheit gewidmet.',
  illustrationsText:
    'Einige der Figuren in der SVG-Asset-Bibliothek sind Zeichnungen aus vier Sets, die unter CC0 1.0 der Gemeinfreiheit gewidmet wurden. Es handelt sich um Humaaans und Open Peeps von Pablo Stanley sowie Toon Characters 1 und Shape Characters von Kenney. Vielen Dank an die Urheber. Die Zeichnungen wurden für GladOffice neu in Einzelteile zerlegt und mit einem Animationsskelett versehen. Die Figuren aus Open Peeps wurden mit der offiziellen Farbpalette dieses Sets koloriert. Die Quelle jeder Zeichnung ist in {assets} aufgeführt.',
  iconsHeading: 'Symbole',
  iconLibrariesText:
    'Die Symbole stammen aus Symbolbibliotheken von Drittanbietern: Phosphor Icons, Octicons und Fluent UI System Icons unter der MIT-Lizenz sowie Lucide unter der ISC-Lizenz. Die vollständigen Lizenzen finden Sie in {notices}.',
  fontsHeading: 'Schriftarten',
  fontsText:
    'Alle in GladOffice enthaltenen Schriftfamilien stehen unter der SIL Open Font License (OFL) oder Apache 2.0. Sie dürfen in Dokumente eingebettet werden. Reservierte Schriftnamen (Reserved Font Names) und etwaige lokale Umbenennungen sind in {notice} und den Schriftlizenzen in {notices} dokumentiert. OFL-Schriftdateien dürfen nicht einzeln verkauft werden.',
  musicHeading: 'Musik und Klänge',
  musicIntro:
    'Die Musik und Klänge in GladOffice werden als Partituren oder als Syntheseparameter im Code gespeichert, nicht als Aufnahmen.',
  musicScores:
    'Eine .gladmusic-Datei enthält Notendaten: Noten, Rhythmus und Instrumentenauswahl. Die Partiturdateien sowohl der Eigenkompositionen als auch der klassischen Stücke stehen unter CC0 1.0 Universal; siehe {scoreLicense}.',
  musicSources:
    'Klassische Partituren stammen aus gemeinfreien Druckausgaben und aus digitalen Notencodierungen unter CC0 oder in der Gemeinfreiheit. Vielen Dank an OpenScore, PDMX, Mutopia und die anderen in {notice} aufgeführten Quellen.',
  musicSynth:
    'Der Synthesizer von GladOffice erzeugt den Klang in Ihrem Browser (Code unter Apache-2.0). Die Instrumentenklänge liegen als Parameterdateien dieses Synthesizers vor und sind Teil der unter Apache-2.0 lizenzierten Software. Die Parameter wurden anhand von CC0- oder gemeinfreien Aufnahmen angepasst, die nicht mitgeliefert werden. Die Quellen finden Sie in {notice} und {assets}.',
  musicEffects:
    'Der Synthesizer erzeugt Klangeffekte aus Syntheseparametern, die im Code definiert sind (Apache-2.0). Einige dieser Parameter wurden aus der Analyse von Referenzaufnahmen abgeleitet, die nicht mitgeliefert werden. Siehe den Abschnitt „Sound effects analysed from recordings“ in {assets}.',
  musicExports:
    'Musik und Klänge, die Sie exportieren oder in Ihre Präsentationen einfügen, sind Ihre Werke und fallen unter die oben genannte zusätzliche Erlaubnis. Dazu gehören MP3, WAV, FLAC, M4A, Partituren in PDF/PNG/SVG und Videos.',
  builtOnHeading: 'Verwendete Projekte und Quellcode',
  builtOnIntro:
    'GladOffice nutzt hauptsächlich die folgenden Engines und Bibliotheken von Drittanbietern (unter anderem):',
  builtOnSvelte: 'Svelte (fast die gesamte Oberfläche, außer Sheets);',
  builtOnText:
    'GenOffice von Mainfunc, Inc. (Genspark), Apache-2.0 (der Dokumenteditor und die Engines zum Lesen, Schreiben und Konvertieren von .docx-, .xlsx- und .pptx-Dateien);',
  builtOnDocs: 'Tiptap und ProseMirror (Docs);',
  builtOnSheets: 'Univer, React, IronCalc und Calamine (Sheets);',
  builtOnPdf:
    'PDFium, PDF.js, pdf-lib, Tesseract und QuickJS (für PDF; Tesseract erkennt auch Text in Bildern);',
  builtOnCode: 'CodeMirror, marked, KaTeX und Mermaid (Code & Text);',
  builtOnMusic: 'VexFlow und tonal (Music);',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz und Mediabunny (Layout, Schriftarten und Video);',
  builtOn3d: 'three.js (3D-Modelle und 3D-Szenen);',
  builtOnPictures:
    'ONNX Runtime, U²-Net (zum Entfernen von Bildhintergründen) und MI-GAN (zum Entfernen von Objekten und Bildfehlern; trainiert mit dem Datensatz Places2, den seine Autoren für akademische Forschung und Lehre anbieten);',
  builtOnUpscale:
    'Real-ESRGAN (zum Hochskalieren von Bildern; von den Entwicklern mit den Bilddatensätzen DF2K und OST trainiert. DIV2K ist Teil von DF2K und wird „ausschließlich für die akademische Forschung zur Verfügung gestellt“);',
  builtOnSpeech:
    'Kokoro, CMUdict, jieba und pypinyin (Offline-Sprachsynthese; die Trainingsdaten der chinesischen Kokoro-Stimmen wurden von LongMaoData lizenziert);',
  builtOnSpeechToText: 'Whisper, Silero VAD und OpenCC (Offline-Spracherkennung);',
  enginesText:
    'Ihre Lizenzen und Urhebernennungen finden Sie in {notices}; weitere Danksagungen stehen in {notice}.',
  mtxText:
    'Der MicroType Express (MTX)-Decoder steht unter MPL-2.0. Sein Quellcode liegt im Repository unter {mtx}.',
  trademarksHeading: 'Erklärung',
  trademarksText:
    'GladOffice ist ein unabhängiges Projekt. Es steht in keiner Verbindung zu Microsoft, Adobe, Genspark oder anderen Unternehmen oder Organisationen. Word, Excel, PowerPoint, PDF und andere genannte Namen sind Marken ihrer jeweiligen Inhaber und dienen ausschließlich zur Beschreibung der Dateiformatkompatibilität.',
  sourceStatementText:
    'Dieses Projekt hat keine proprietäre Software mit geschlossenem Quellcode disassembliert oder rückentwickelt. Sämtlicher externer Code und alle externen Bibliotheken sind freie und quelloffene Software unter freizügigen Lizenzen (wie MIT, Apache 2.0 und BSD) oder Lizenzen mit schwachem Copyleft (MPL 2.0); Code unter Lizenzen mit starkem Copyleft wie GPL, AGPL oder LGPL wird nicht verwendet.',
  copyrightHeading: 'Urheberrechtliche Anliegen',
  copyrightText:
    'Bei urheberrechtlichen Anliegen wenden Sie sich bitte an {email} und nennen Sie das betroffene Material sowie die Einzelheiten, damit wir den Sachverhalt prüfen können.',
  scoreLicenseLink: 'Partiturlizenz (CC0 1.0)',
  assetModificationsLink: 'Änderungen an Ressourcen',

  // Connector (connector.html)
  connectorTitle: 'GladOffice-Konnektor',
  connectorDescription:
    'Installieren Sie den GladOffice-Konnektor, ein kleines Programm, mit dem KI-Tools auf Ihrem Computer mit GladOffice arbeiten können.',
  connectorIntro:
    'KI-Tools auf Ihrem Computer wie Claude Code, Codex oder Cursor arbeiten über ein kleines Programm auf demselben Computer mit GladOffice: den GladOffice-Konnektor. Eine Webseite oder Browsererweiterung kann diese Aufgabe nicht übernehmen. Deshalb installieren Sie ihn einmalig außerhalb des Browsers.',
  connectorInstallHeading: 'Installieren',
  connectorNode:
    'Der Konnektor benötigt Node.js 22.12 oder neuer. Führen Sie den Befehl für Ihr System in einem Terminal aus: Er verbindet Ihre Browser und KI-Tools in einem Schritt.',
  connectorMacLinux: 'macOS und Linux',
  connectorWindows: 'Windows (PowerShell)',
  connectorDevelopers: 'Entwickler (npm)',
  connectorAfter:
    'Starten Sie anschließend die bereits laufenden KI-Tools neu, damit sie den Konnektor finden, und wählen Sie in der GladOffice-Browsererweiterung „Erneut versuchen“.',
  connectorRemoveHeading: 'Entfernen',
  connectorRemove:
    'Um die Verbindung zwischen Ihren Browsern und KI-Tools zu trennen, führen Sie aus:',
  connectorReleases:
    'Die Installationsskripte sind Teil jeder GladOffice-Version ({releases}). Sie prüfen, ob Node.js vorhanden ist, und führen dann den obigen Einrichtungsbefehl aus.',
  copy: 'Kopieren',
  copied: 'Kopiert',

  // Privacy
  privacyTitle: 'Datenschutz',
  privacyDescription:
    'GladOffice erfasst keinerlei Informationen über Sie. Ihre Dokumente verlassen Ihr Gerät nie.',
  privacyIntro:
    'GladOffice läuft in Ihrem Browser. Wir erfassen keinerlei Informationen über Sie, und Ihre Dokumente verlassen Ihr Gerät nie.',
  noneHeading: 'Was es bei uns nicht gibt',
  noneAnalytics: 'Keine Analysen oder Statistiken jeglicher Art.',
  noneTracking: 'Keine Werbung und kein Tracking durch Social-Media-Plugins.',
  noneAccounts: 'Keine Konten.',
  noneCookies:
    'Es werden keine Cookies oder vergleichbaren Daten an einen Server gesendet. Was GladOffice in Ihrem Browser speichert, dient ausschließlich dem Betrieb der App: Ihre Einstellungen (etwa Sprache, Design und der von Ihnen für Kommentare angegebene Name), die Liste zuletzt verwendeter Dateien und Wiederherstellungskopien. Diese Daten bleiben in Ihrem Browser, werden nie zwischen Geräten synchronisiert und werden gelöscht, wenn Sie die Browserdaten dieser Website löschen. In den Einstellungen können Sie Ihre Einstellungen in eine Datei exportieren, auf Wunsch zusammen mit den im Browser gespeicherten Dokumenten, und sie wieder importieren. Die Datei bleibt an dem von Ihnen gewählten Speicherort. Schlüssel für KI-Anbieter werden nie exportiert. Die Website selbst ist statisch; die App läuft lokal in Ihrem Browser.',
  noneFonts:
    'Keine externen Schriftarten. Alle Schriftarten werden auf unserer eigenen Domain bereitgestellt; wir nutzen weder Google Fonts noch andere Schriftdienste.',
  noneResources:
    'Keine externen Ressourcen. Vorlagen und andere Dateien werden auf unserer eigenen Domain bereitgestellt; wir laden oder betten keine Inhalte anderer Websites ein.',
  documentsHeading: 'Ihre Dokumente',
  documentsText:
    'Dokumente, die Sie öffnen, erstellen oder bearbeiten, verlassen Ihr Gerät nie. Abgesehen von dem, was an einen KI-Anbieter geht (siehe unten), gibt es drei Ausnahmen, und alle lösen Sie selbst aus. Wenn eine andere Website eine Datei an GladOffice sendet und Sie dem Öffnen zustimmen, wird die bearbeitete Datei beim Speichern an diese Website zurückgesendet. Die Handy-Fernbedienung der Desktop-App sendet die Folien und Ihre Referentennotizen unverschlüsselt über das lokale Netzwerk an das Handy. Wenn Sie eine Website veröffentlichen, gehen ihre Dateien an den Dienst, den Sie gewählt haben (siehe unten).Die Liste zuletzt verwendeter Dateien und die Wiederherstellungskopien, die ungespeicherte Änderungen schützen, liegen im Browserspeicher (IndexedDB). Der Offline-Cache enthält ausschließlich die App und die Dateien, die sie von unseren eigenen Websites herunterlädt (Vorlagen, Bilder, Musik und Schriften sowie nach deren erster Nutzung den Konverter, Texterkennungsdaten, KI-Modelle und Stimmen), niemals Ihre Dokumente.',
  aiHeading: 'KI',
  aiText:
    'KI ist standardmäßig ausgeschaltet. Wenn Sie Ihren eigenen KI-Anbieter eingerichtet haben, werden Inhalte nur dann direkt aus Ihrem Browser an ihn übermittelt, wenn Sie auf „Senden“ klicken oder einen KI-Befehl starten, etwa „Dokument übersetzen“, „Rechtschreibung prüfen“ oder „Bild generieren“. „Verbindung testen“ und „Diese Einstellungen verwenden“ senden einen kurzen Test. Es ist kein Server von uns zwischengeschaltet, und Ihre Schlüssel bleiben auf Ihrem Gerät. Texterkennung, Spracherkennung, Hintergrundentfernung, Objektentfernung mit KI, „Intelligent vergrößern und verbessern“, „Intelligent entrauschen“ und Sprachausgabe brauchen keinen Anbieter. Sie laufen auf Ihrem Gerät; die Modelle und Daten werden bei der ersten Nutzung von unserer eigenen Website heruntergeladen, und die verarbeiteten Inhalte bleiben auf Ihrem Gerät.',
  externalHeading: 'Externe Inhalte in Dokumenten',
  externalText:
    'Bilder, die in einem Dokument von anderen Websites verlinkt sind, werden nicht geladen. Stattdessen zeigt GladOffice einen Platzhalter oder Link an, sodass beim Öffnen eines Dokuments nie eine andere Website kontaktiert wird. Inhalte wie Videos oder Karten, die Sie selbst in Design, Website & App und Slides einbetten, werden erst dann von der jeweiligen Website geladen, wenn Sie auf „Vorschau“ klicken. Eine von Ihnen exportierte Website lädt sie wie üblich. Wenn Sie ein Dokument mit Zeitstempel signieren, wird nur ein Fingerabdruck der Signatur an den von Ihnen angegebenen Zeitstempelserver gesendet.',
  publishHeading: 'Eine Website veröffentlichen',
  publishText:
    'Wenn Sie auf „Veröffentlichen“ klicken, sendet GladOffice die Dateien der Website und Ihr Zugriffstoken oder Ihre Anmeldung direkt von Ihrem Gerät an den Dienst, den Sie gewählt haben, Cloudflare oder GitHub, und an niemanden sonst. Wenn Sie auf „Anmelden“ klicken oder die Artikel einer veröffentlichten Website öffnen oder speichern, kommuniziert GladOffice ebenfalls direkt mit diesem Dienst. Sonst wird nichts gesendet, bevor Sie auf „Veröffentlichen“ klicken. Die veröffentlichte Website kann jeder öffnen, und die Dateien eines öffentlichen Repositorys kann jeder sehen.',
  publishToken:
    'Das Token oder die Anmeldung ist nie Teil eines Dokuments oder einer Sicherung der Einstellungen. In der Desktop-App werden sie im Schlüsselbund Ihres Systems gespeichert oder, wenn es keinen gibt, nur bis zum Schließen der App behalten; die Befehlszeile speichert ihre Anmeldung in einer Datei, die nur Sie lesen können. In der Web-App, die nur auf GitHub veröffentlicht, bleibt das Token im Arbeitsspeicher, bis Sie die Seite schließen oder neu laden, oder es wird, wenn Sie es speichern lassen, unverschlüsselt in diesem Browser gespeichert, bis Sie die Websitedaten löschen. „Token vergessen“ oder „Abmelden“ entfernt das Token bzw. die Anmeldung jederzeit.',
  publishKept:
    'Das Dokument merkt sich, wo die Website liegt: bei Cloudflare Konto, Name und Adresse, bei GitHub Repository, Branch und Ordner. Im Repository liegen außerdem die interne ID des Dokuments und eine Liste der Dateien der Website.',
  logsHeading: 'Serverprotokolle',
  logsText:
    'Die Website besteht aus statischen Seiten, die bei Cloudflare gehostet werden; wir betreiben keinen eigenen Server und führen keine Zugriffsprotokolle. Um Seiten bereitzustellen und Angriffe abzuwehren, verarbeitet Cloudflare technische Angaben zu jedem Besuch (etwa IP-Adresse und Browserinformationen sowie bei Bedarf ein Sicherheitscookie) gemäß {cloudflarePolicy}, außerhalb unserer Kontrolle. Wir haben sämtliche optionalen Statistikfunktionen von Cloudflare deaktiviert (etwa Web Analytics und Browser-Performance-Auswertungen), und unsere Seiten enthalten keinerlei Analyseskripte; das Dashboard zeigt nur die in der Plattform integrierten Gesamtsummen, niemals einzelne Besucher.',
  cloudflarePolicy: 'seiner eigenen Datenschutzerklärung',
  logsOtherSites:
    'Unsere anderen Websites unter gladoffice.com (Vorlagen: tmpl…; Schriften: font…; Bilder: img…; Bilder der Stil-Website: thumb… und preview…; Paketquelle der Desktop-App: apt…) und die Dateien des Dokumentkonverters werden auf dieselbe Weise gehostet.',
  extensionHeading: 'Browsererweiterung und KI-Tools auf Ihrem Computer',
  extensionText:
    'Die Browsererweiterung von GladOffice ist optional. Sie läuft nur auf gladoffice.com, fordert zwei Berechtigungen an (um mit einem Programm auf Ihrem Computer zu kommunizieren und um ihre eigenen Einstellungen zu speichern), erfasst nichts und sendet nichts ins Internet. Sie leitet nur Nachrichten zwischen der GladOffice-Seite und dem GladOffice-Kommandozeilentool auf Ihrem Computer weiter. Über dieses Kommandozeilentool kann ein KI-Tool, das Sie selbst ausführen, die auf der Seite geöffneten Dokumente lesen und bearbeiten. Eine Verbindung wird erst hergestellt, wenn Sie sie auf der Seite erlauben. Solange ein Tool verbunden ist, zeigt die Seite das an. Sie können die Verbindung jederzeit trennen. Die Desktop-App akzeptiert dieselben Verbindungen, aber nur von Ihrem eigenen Computer. Was ein solches Tool an seinen KI-Anbieter weiterleitet, hängt vom Tool und vom Anbieter ab.',
  extensionSees:
    'Sobald Sie ein solches Tool zugelassen haben, liest es, ohne Sie erneut zu fragen. Dazu gehören zwei Listen. Ihre offenen Tabs in GladOffice: jeweils Name und Art, ob es ungespeicherte Änderungen gibt, in welchen Formaten gespeichert werden kann und was gerade abgespielt wird. Ihre zuletzt verwendeten Dateien: jeweils Name, Art, Größe und Datum der letzten Änderung, ob Sie die Datei mit einem Stern markiert haben und ob sie geöffnet ist. Die Listen enthalten nichts vom Inhalt der Dateien.',
  extensionOpenCheck:
    'Ein Programm auf Ihrem Computer, das eine Datei mit ihrem vollständigen Pfad benennt, kann ohne Rückfrage erfahren, ob diese Datei in GladOffice geöffnet ist und ungespeicherte Änderungen hat. So überschreibt es Ihre Arbeit nicht.',
  extensionLimitedUse:
    'Die Nutzung von Informationen durch GladOffice Bridge entspricht der Nutzerdatenrichtlinie des Chrome Web Store, einschließlich der Anforderungen zur eingeschränkten Nutzung (Limited Use).',
  desktopHeading: 'Desktop- und mobile Apps, Kommandozeile',
  desktopText:
    'Die Desktop- und Mobil-Apps sowie das Befehlszeilenwerkzeug erfassen keine Daten. In den Apps funktioniert KI wie oben beschrieben, mit zwei Unterschieden: Anfragen gehen von der App statt von einem Browser aus; Schlüssel, die Sie speichern möchten, werden im sicheren Speicher des Systems abgelegt. Die Desktop-App sucht etwa einmal täglich auf GitHub, wo ihre Versionen veröffentlicht werden, nach einer neuen Version. Sie übermittelt dabei außer ihrer Versionsnummer keine Kennung. Unter „Updates und Speicher“ können Sie festlegen, dass Sie vorher benachrichtigt werden oder dass überhaupt nicht nach Updates gesucht wird. Das Befehlszeilenwerkzeug lädt nur Bilder herunter, deren Adresse Sie ihm angeben, sowie Vorlagen, Musik, Bilder und Texterkennungsdateien von unseren eigenen Websites, wenn ein Befehl sie benötigt; sein Befehl verify-site liest außerdem die Website, die Sie nennen, und die Liste der Versionen auf GitHub. Seine Befehle publish und content verbinden sich, wenn Sie sie ausführen, mit Ihrem Zugriffstoken mit Cloudflare oder GitHub, um eine Website zu veröffentlichen oder ihre Artikel zu lesen und zu speichern.',
  changesHeading: 'Änderungen',
  changesText: 'Wenn sich diese Seite ändert, aktualisieren wir das Datum am Ende.',
  questionsHeading: 'Anregungen und Fragen',
  questionsText:
    'Anregungen und Fragen sind als Issues und Diskussionen auf GitHub ({github}) oder per E-Mail an {email} willkommen.',
  updated: 'Zuletzt aktualisiert: {date}',
} satisfies SiteStrings
