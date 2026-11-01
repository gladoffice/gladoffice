// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: 'Otwórz GladOffice',
  navAbout: 'O aplikacji',
  navPrivacy: 'Prywatność',
  navLicenses: 'Licencje',
  navStyles: 'Style',
  opensInNewTab: 'otwiera się w nowej karcie',

  // Not found (404.html)
  notFoundTitle: 'Nie znaleziono strony',
  notFoundText: 'Pod tym adresem nic nie ma. Link może być nieaktualny lub zawierać literówkę.',

  // About
  aboutTitle: 'O GladOffice',
  aboutDescription:
    'GladOffice to bezpłatny pakiet biurowy działający w Twojej przeglądarce, bez konta. Twoje pliki pozostają na Twoim urządzeniu.',
  aboutIntro: 'GladOffice to bezpłatny pakiet biurowy działający w Twojej przeglądarce.',
  aboutApps:
    'Obejmuje dokumenty, arkusze kalkulacyjne, prezentacje, PDF, projekty, makiety witryn i aplikacji oraz kod i tekst.',
  aboutNoAccount: 'Nie wymaga konta.',
  aboutOffline: 'Działa offline.',
  aboutLocal: 'Twoje pliki pozostają na Twoim urządzeniu.',
  aboutFormats: 'Otwiera i zapisuje pliki Word, Excel, PowerPoint i PDF.',
  aboutAi: 'Opcjonalna AI z własnym dostawcą.',
  versionHeading: 'Wersja',
  version: 'Wersja {version}',
  licensesPointer: 'Kod źródłowy, licencje i zezwolenia: {licenses}.',
  connectorPointer:
    'Narzędzia AI na Twoim komputerze, takie jak Claude Code lub Codex, mogą pracować w GladOffice za pośrednictwem narzędzia „{connector}”.',
  licenseLink: 'Licencja',
  thirdPartyNotices: 'Informacje prawne stron trzecich',
  noticeLink: 'Informacja prawna',
  converterText:
    'Opcjonalny konwerter otwiera i zapisuje starsze pliki Office i OpenDocument (doc, xls, ppt, odt, ods, odp i rtf), korzystając z LibreOffice skompilowanego dla WebAssembly i udostępnianego na licencji Mozilla Public License 2.0. Jego kod źródłowy: {libreoffice}. Nasze zmiany w nim oraz skrypty służące do jego kompilacji: {buildScripts}.',
  contactHeading: 'Kontakt',
  contactText: 'Pytania i sugestie możesz przesyłać na adres {email}.',
  privacyPointer: 'Jak GladOffice postępuje z Twoimi danymi: {privacy}.',

  // Licences & credits
  licensesTitle: 'Licencje i informacje o autorach',
  licensesDescription:
    'Licencje, zezwolenia i informacje o autorach dotyczące GladOffice, jego bibliotek oraz utworów, które za jego pomocą tworzysz.',
  openSourceHeading: 'Otwarte oprogramowanie',
  openSourceText:
    'GladOffice jest otwartym oprogramowaniem na licencji Apache-2.0: {license}. Kod źródłowy: {github}. Komponenty stron trzecich zachowują własne licencje.',
  ownershipHeading: 'Twoje pliki należą do Ciebie',
  ownershipText:
    'Dokumenty i inne utwory, które tworzysz, należą do Ciebie. Nie rościmy sobie do nich żadnych praw.',
  permissionHeading: 'Dodatkowe zezwolenie towarzyszące licencji Apache-2.0',
  permissionText:
    'W uzupełnieniu licencji MIT dokumenty, slajdy, witryny, filmy, muzyka i inne utwory, które tworzysz przy użyciu szablonów, obrazów, ikon, muzyki i dźwięków GladOffice, mogą być wykorzystywane w dowolnym celu, w tym komercyjnie, bez podawania autorstwa i bez zamieszczania jakiejkolwiek informacji o licencji.',
  permissionScope:
    'To zezwolenie dotyczy Twoich utworów. Czcionki i komponenty stron trzecich zachowują własne licencje.',
  templatesHeading: 'Szablony',
  templatesText: 'Szablony GladOffice są tworzone przez współtwórców projektu z pomocą AI.',
  templatesGallery:
    'Szablony witryn z kolekcji TheGallery są adaptacją projektu TheGallery (autor: Kyle Provost; licencja MIT, prawa autorskie 2026 Kyle Provost), który również powstał z pomocą AI. Wszystkie szablony są udostępniane na licencji MIT, z opisanym powyżej dodatkowym zezwoleniem dotyczącym utworów, które z nich tworzysz.',
  picturesHeading: 'Obrazy',
  picturesText:
    'Obrazy GladOffice są tworzone przez współtwórców projektu z pomocą AI i przekazywane do domeny publicznej na podstawie CC0 1.0 Universal.',
  picturesGallery:
    'Obrazy w szablonach witryn TheGallery pochodzą z kodu samych witryn i są udostępniane na licencji MIT: TheGallery, prawa autorskie 2026 Kyle Provost. Dziękujemy. Pełne informacje o autorstwie i licencja znajdują się w dokumencie „{notice}”.',
  iconsHeading: 'Ikony',
  iconsText:
    'Phosphor Icons to biblioteka ikon strony trzeciej udostępniana na licencji MIT. Jej pełna licencja znajduje się w dokumencie „{notices}”.',
  fontsHeading: 'Czcionki',
  fontsText:
    'Wszystkie rodziny czcionek dołączone do GladOffice są udostępniane na licencji SIL Open Font License (OFL) lub Apache 2.0. Dozwolone jest ich osadzanie w dokumentach. Zastrzeżone nazwy czcionek i wszelkie lokalne zmiany nazw są udokumentowane w dokumencie „{notice}” oraz w licencjach czcionek zawartych w dokumencie „{notices}”. Plików czcionek OFL nie wolno sprzedawać jako samodzielnych produktów.',
  musicHeading: 'Muzyka i dźwięki',
  musicIntro:
    'Muzyka i dźwięki w GladOffice są przechowywane w postaci nut lub parametrów syntezy w kodzie, a nie nagrań.',
  musicScores:
    'Plik .gladmusic zawiera dane nutowe: nuty, rytm i wybór instrumentu. Pliki z nutami zarówno utworów oryginalnych, jak i klasycznych są udostępniane na warunkach CC0 1.0 Universal; zobacz dokument „{scoreLicense}”.',
  musicSources:
    'Nuty utworów klasycznych pochodzą z druków w domenie publicznej oraz zapisów cyfrowych na warunkach CC0 lub w domenie publicznej. Dziękujemy projektom OpenScore, PDMX, Mutopia i pozostałym źródłom wymienionym w dokumencie „{notice}”.',
  musicSynth:
    'Dźwięk jest generowany w Twojej przeglądarce przez syntezator GladOffice (kod na licencji Apache-2.0). Dźwięki instrumentów to pliki parametrów tego syntezatora, stanowiące część oprogramowania na licencji Apache-2.0, dopasowane do nagrań na warunkach CC0 lub w domenie publicznej, które nie są dołączane. Źródła znajdują się w dokumentach „{notice}” i „{assets}”.',
  musicEffects:
    'Efekty dźwiękowe są generowane przez syntezator na podstawie parametrów syntezy zdefiniowanych w kodzie (MIT). Niektóre z tych parametrów uzyskano poprzez analizę nagrań referencyjnych, które nie są dołączane; zobacz „Sound effects analysed from recordings” w dokumencie „{assets}”.',
  musicExports:
    'Muzyka i dźwięki, które eksportujesz lub umieszczasz w swoich prezentacjach, są Twoimi utworami objętymi opisanym powyżej dodatkowym zezwoleniem. Obejmuje to MP3, WAV, FLAC, M4A, nuty w formatach PDF/PNG/SVG i filmy.',
  builtOnHeading: 'Wykorzystane technologie i kod źródłowy',
  builtOnIntro:
    'GladOffice korzysta głównie z następujących silników i bibliotek stron trzecich (między innymi):',
  builtOnSvelte: 'Svelte (prawie cały interfejs, z wyjątkiem Sheets);',
  builtOnText:
    'GenOffice autorstwa Mainfunc, Inc. (Genspark), Apache-2.0 (edytor dokumentów oraz silniki odczytujące, zapisujące i konwertujące pliki .docx, .xlsx i .pptx);',
  builtOnDocs: 'Tiptap i ProseMirror (Docs);',
  builtOnSheets: 'Univer, React, IronCalc i Calamine (Sheets);',
  builtOnPdf: 'PDFium, PDF.js, pdf-lib, Tesseract i QuickJS (PDF);',
  builtOnCode: 'CodeMirror, marked, KaTeX i Mermaid (Code & Text);',
  builtOnMusic: 'VexFlow i tonal (Music);',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz i Mediabunny (układ, czcionki i wideo).',
  enginesText:
    'Ich licencje i informacje o autorach znajdują się w dokumencie „{notices}”; dalsze podziękowania zawiera dokument „{notice}”.',
  mtxText:
    'Dekoder MicroType Express (MTX) jest udostępniany na licencji MPL-2.0. Jego kod źródłowy znajduje się w repozytorium pod ścieżką {mtx}.',
  trademarksHeading: 'Oświadczenie',
  trademarksText:
    'GladOffice jest niezależnym projektem. Nie jest powiązany z firmami Microsoft, Adobe, Genspark ani żadną inną firmą lub organizacją. Word, Excel, PowerPoint, PDF i inne wymienione nazwy są znakami towarowymi ich odpowiednich właścicieli i są używane wyłącznie do opisania zgodności z formatami plików.',
  sourceStatementText:
    'W ramach tego projektu nie dokonano dezasemblacji ani inżynierii wstecznej żadnego własnościowego oprogramowania o zamkniętym kodzie źródłowym. Cały wykorzystywany w nim zewnętrzny kod i wszystkie biblioteki są wolnym i otwartym oprogramowaniem na licencjach liberalnych (takich jak MIT, Apache 2.0 i BSD) lub licencjach ze słabym copyleft (MPL 2.0); projekt nie korzysta z kodu na licencjach z silnym copyleft, takich jak GPL, AGPL lub LGPL.',
  copyrightHeading: 'Zastrzeżenia dotyczące praw autorskich',
  copyrightText:
    'Jeśli masz zastrzeżenia dotyczące praw autorskich, napisz na adres {email}, wskazując dany element i podając szczegóły, abyśmy mogli zbadać sprawę.',
  scoreLicenseLink: 'Licencja nut (CC0 1.0)',
  assetModificationsLink: 'Modyfikacje zasobów',

  // Connector (connector.html)
  connectorTitle: 'Konektor GladOffice',
  connectorDescription:
    'Zainstaluj konektor GladOffice, niewielki program umożliwiający narzędziom AI na Twoim komputerze współpracę z GladOffice.',
  connectorIntro:
    'Narzędzia AI na Twoim komputerze, takie jak Claude Code, Codex lub Cursor, współpracują z GladOffice za pośrednictwem niewielkiego programu na tym samym komputerze: konektora GladOffice. Strona internetowa ani rozszerzenie przeglądarki nie mogą być tym programem, więc instalujesz go raz, poza przeglądarką.',
  connectorInstallHeading: 'Zainstaluj',
  connectorNode:
    'Konektor wymaga Node.js w wersji 22.12 lub nowszej. Uruchom w terminalu polecenie dla Twojego systemu: połączy ono Twoje przeglądarki i narzędzia AI w jednym kroku.',
  connectorMacLinux: 'macOS i Linux',
  connectorWindows: 'Windows (PowerShell)',
  connectorDevelopers: 'Deweloperzy (npm)',
  connectorAfter:
    'Następnie uruchom ponownie wcześniej uruchomione narzędzia AI, aby wykryły konektor, i wybierz „Spróbuj ponownie” w rozszerzeniu przeglądarki GladOffice.',
  connectorRemoveHeading: 'Usuń',
  connectorRemove: 'Aby ponownie rozłączyć Twoje przeglądarki i narzędzia AI, uruchom:',
  connectorReleases:
    'Skrypty instalacyjne są częścią każdego wydania GladOffice ({releases}). Sprawdzają obecność Node.js, a następnie uruchamiają powyższe polecenie konfiguracji.',
  copy: 'Kopiuj',
  copied: 'Skopiowano',

  // Privacy
  privacyTitle: 'Prywatność',
  privacyDescription:
    'GladOffice nie zbiera żadnych informacji o Tobie. Twoje dokumenty nigdy nie opuszczają Twojego urządzenia.',
  privacyIntro:
    'GladOffice działa w Twojej przeglądarce. Nie zbieramy żadnych informacji o Tobie, a Twoje dokumenty nigdy nie opuszczają Twojego urządzenia.',
  noneHeading: 'Czego u nas nie ma',
  noneAnalytics: 'Żadnej analityki ani statystyk jakiegokolwiek rodzaju.',
  noneTracking: 'Żadnych reklam ani śledzenia przez wtyczki mediów społecznościowych.',
  noneAccounts: 'Żadnych kont.',
  noneCookies:
    'Żadne pliki cookie ani podobne dane nie są wysyłane na serwer. To, co GladOffice przechowuje w Twojej przeglądarce (ustawienia takie jak język i motyw, ostatnie pliki, kopie odzyskiwania), służy wyłącznie działaniu aplikacji: pozostaje w Twojej przeglądarce, nigdy nie jest synchronizowane między urządzeniami i jest usuwane, gdy wyczyścisz dane przeglądarki dla tej witryny. Sama witryna jest statyczna; aplikacja działa lokalnie w Twojej przeglądarce.',
  noneFonts:
    'Żadnych zewnętrznych czcionek. Wszystkie czcionki są hostowane w naszej własnej domenie; nie korzystamy z Google Fonts ani z żadnej innej usługi udostępniającej czcionki.',
  noneResources:
    'Żadnych zewnętrznych zasobów. Szablony i inne pliki są hostowane w naszej własnej domenie; nie stosujemy bezpośrednich odwołań do zasobów innych witryn ani nie osadzamy ich treści.',
  documentsHeading: 'Twoje dokumenty',
  documentsText:
    'Dokumenty, które otwierasz, tworzysz i edytujesz, nigdy nie opuszczają Twojego urządzenia. Lista ostatnich plików i kopie odzyskiwania chroniące niezapisaną pracę są przechowywane w pamięci Twojej przeglądarki (IndexedDB). Pamięć podręczna offline zawiera tylko aplikację, szablony i czcionki, nigdy Twoje dokumenty.',
  aiHeading: 'AI',
  aiText:
    'AI jest domyślnie wyłączona. Dopiero gdy skonfigurujesz własnego dostawcę AI i naciśniesz „Wyślij”, treść trafia bezpośrednio z Twojej przeglądarki do tego dostawcy, zgodnie z jego polityką prywatności. Nie pośredniczy w tym żaden nasz serwer, a Twoje klucze pozostają na Twoim urządzeniu.',
  externalHeading: 'Zewnętrzne treści w dokumentach',
  externalText:
    'Obrazy z innych witryn, do których odwołuje się dokument, nie są wczytywane: GladOffice wyświetla zamiast nich symbol zastępczy lub link, więc otwarcie dokumentu nigdy nie powoduje połączenia z inną witryną.',
  logsHeading: 'Dzienniki serwera',
  logsText:
    'Witryna składa się ze statycznych stron hostowanych w Cloudflare; nie prowadzimy własnego serwera ani nie przechowujemy dzienników dostępu. Aby dostarczać strony i blokować ataki, Cloudflare przetwarza szczegóły techniczne każdej wizyty (takie jak adres IP i dane przeglądarki, a w razie potrzeby także plik cookie związany z bezpieczeństwem) zgodnie z {cloudflarePolicy}, bez naszej kontroli. Wyłączyliśmy wszystkie opcjonalne funkcje statystyczne Cloudflare (takie jak Web Analytics i dane o wydajności przeglądarki), a nasze strony nie zawierają żadnego skryptu analitycznego; panel pokazuje wyłącznie zbiorcze liczniki wbudowane w platformę, nigdy poszczególnych odwiedzających.',
  cloudflarePolicy: 'własną polityką prywatności',
  logsOtherSites:
    'Nasze pozostałe witryny w domenie gladoffice.com (witryny szablonów, tmpl…; witryny czcionek, font…; witryny obrazów, img…) oraz pliki konwertera dokumentów są hostowane w ten sam sposób.',
  extensionHeading: 'Rozszerzenie przeglądarki i narzędzia AI na Twoim komputerze',
  extensionText:
    'Rozszerzenie przeglądarki GladOffice jest opcjonalne. Działa tylko w domenie gladoffice.com, prosi o jedno uprawnienie (do komunikacji z programem na Twoim komputerze), niczego nie zbiera i niczego nie wysyła do internetu. Przekazuje jedynie wiadomości między stroną GladOffice a narzędziem wiersza poleceń GladOffice na Twoim komputerze, za pośrednictwem którego samodzielnie uruchomione przez Ciebie narzędzie AI może odczytywać i edytować dokumenty otwarte na stronie. Nic się nie łączy, dopóki nie zezwolisz na to na stronie; gdy narzędzie jest połączone, strona o tym informuje, a Ty możesz rozłączyć je w dowolnym momencie. Aplikacja komputerowa akceptuje te same połączenia, wyłącznie z Twojego własnego komputera. To, co takie narzędzie przesyła dalej swojemu dostawcy AI, zależy od tego narzędzia i tego dostawcy.',
  desktopHeading: 'Aplikacje komputerowe i mobilne, wiersz poleceń',
  desktopText:
    'Aplikacje komputerowe i mobilne oraz narzędzie wiersza poleceń niczego nie zbierają. W aplikacjach AI działa tak, jak opisano powyżej, z tą różnicą, że żądania są wysyłane z aplikacji zamiast z przeglądarki, a klucze, które polecisz zapamiętać, są przechowywane w bezpiecznym magazynie systemowym. Narzędzie wiersza poleceń nie wysyła żadnych własnych żądań sieciowych.',
  changesHeading: 'Zmiany',
  changesText: 'Gdy ta strona się zmienia, aktualizujemy datę na jej końcu.',
  questionsHeading: 'Sugestie i pytania',
  questionsText:
    'Sugestie i pytania możesz przesyłać w zgłoszeniach i dyskusjach w serwisie GitHub ({github}) lub e-mailem na adres {email}.',
  updated: 'Ostatnia aktualizacja: {date}',
} satisfies SiteStrings
