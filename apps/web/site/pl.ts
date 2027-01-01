// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: 'Otwórz {brand}',
  navAbout: 'O aplikacji',
  navPrivacy: 'Prywatność',
  navLicenses: 'Licencje',
  navStyles: 'Style',
  navHelp: 'Pomoc',
  navDocs: 'Dokumentacja',
  opensInNewTab: 'otwiera się w nowej karcie',

  // Not found (404.html)
  notFoundTitle: 'Nie znaleziono strony',
  notFoundText: 'Pod tym adresem nic nie ma. Link może być nieaktualny lub zawierać literówkę.',

  // About
  aboutTitle: 'O {brand}',
  aboutDescription:
    'Czym jest ta aplikacja i co robi, która wersja jest w sieci, gdzie są jej kod źródłowy i licencje oraz jak się z nami skontaktować.',
  aboutIntro:
    '{brand} to bezpłatny pakiet biurowy o otwartym kodzie, dostępny w przeglądarce i na komputerze.',
  aboutApps:
    'Obsługuje dokumenty, arkusze kalkulacyjne, prezentacje, PDF, projekty graficzne, makiety witryn i aplikacji, wideo, obrazy, rysunki wektorowe, muzykę, dźwięk, kod i tekst.',
  aboutNoAccount: 'Bez konta i bez śledzenia.',
  aboutOffline: 'Działa offline.',
  aboutLocal: 'Twoje pliki pozostają na Twoim urządzeniu.',
  aboutFormats: 'Otwiera i zapisuje pliki Word, Excel, PowerPoint i PDF.',
  aboutAi:
    'Z AI możesz korzystać opcjonalnie u wybranego przez siebie dostawcy. Rozpoznawanie tekstu, usuwanie tła i obiektów oraz synteza mowy działają na twoim urządzeniu.',
  versionHeading: 'Wersja',
  version: 'Wersja {version}',
  licensesPointer: 'Kod źródłowy, licencje i zezwolenia: {licenses}.',
  footerLicence: 'Tekst {text} · Obrazy {pictures} · Kod {code}',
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
    'GladOffice jest otwartym oprogramowaniem na licencji Apache License 2.0 ({license}). Kod źródłowy znajdziesz pod adresem {github}. Komponenty stron trzecich zachowują własne licencje.',
  ownershipHeading: 'Twoje pliki należą do Ciebie',
  ownershipText:
    'Dokumenty i inne utwory, które tworzysz, należą do Ciebie. Nie rościmy sobie do nich żadnych praw.',
  permissionHeading: 'Dodatkowe zezwolenie dotyczące Twoich utworów',
  permissionText:
    'Ponadto dokumenty, slajdy, witryny, filmy, muzykę i inne utwory, które tworzysz przy użyciu szablonów, obrazów, ikon, muzyki i dźwięków GladOffice, można wykorzystywać w dowolnym celu, również komercyjnie, bez podawania autorstwa i bez zamieszczania informacji o licencji.',
  permissionScope:
    'To zezwolenie dotyczy Twoich utworów. Czcionki i komponenty stron trzecich zachowują własne licencje.',
  templatesHeading: 'Szablony',
  templatesText: 'Szablony GladOffice są tworzone przez współtwórców projektu z pomocą AI.',
  websiteTextHeading: 'Teksty w witrynach i prompty',
  websiteText:
    'Teksty dostępne wyłącznie w witrynach GladOffice, czyli opisy stylów w witrynie „Style” i artykuły w witrynie „Pomoc”, są udostępniane na licencji {ccBySa}. Teksty dołączone również do aplikacji lub narzędzia wiersza poleceń, takie jak poradniki dla AI i pomoc w aplikacji, podlegają wraz z kodem licencji Apache 2.0.',
  promptsText:
    'Prompty, które możesz skopiować z witryny „Style GladOffice” i z aplikacji, są przekazywane do domeny publicznej na podstawie {cc0}.',
  promptsCheck:
    'Sprawdź wynik wygenerowany przez AI na podstawie promptu, zanim go użyjesz. Upewnij się także, że nie narusza niczyich praw.',
  picturesHeading: 'Obrazy',
  picturesText:
    'Obrazy GladOffice są tworzone przez współtwórców projektu z pomocą AI i przekazywane do domeny publicznej na podstawie CC0 1.0 Universal.',
  illustrationsText:
    'Niektóre postacie w bibliotece zasobów SVG to rysunki pochodzące z czterech zestawów przekazanych do domeny publicznej na podstawie CC0 1.0. Zestawy Humaaans i Open Peeps stworzył Pablo Stanley, a zestawy Toon Characters 1 i Shape Characters przygotował Kenney. Dziękujemy autorom. Na potrzeby GladOffice rysunki ponownie podzielono na osobne części i wyposażono w szkielety do animacji. Postacie z Open Peeps pokolorowano przy użyciu oficjalnej palety barw tego zestawu. Źródło każdego rysunku podano w dokumencie „{assets}”.',
  iconsHeading: 'Ikony',
  iconLibrariesText:
    'Ikony pochodzą z bibliotek ikon stron trzecich: Phosphor Icons, Octicons i Fluent UI System Icons udostępnianych na licencji MIT oraz Lucide udostępnianej na licencji ISC. Pełne teksty ich licencji znajdują się w dokumencie „{notices}”.',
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
    'Syntezator GladOffice generuje dźwięk w Twojej przeglądarce (kod na licencji Apache-2.0). Dźwięki instrumentów są zapisane w plikach parametrów tego syntezatora, które stanowią część oprogramowania na licencji Apache-2.0. Parametry dopasowano do nagrań udostępnionych na warunkach CC0 lub znajdujących się w domenie publicznej. Nagrania nie są dołączane do oprogramowania. Źródła znajdują się w dokumentach „{notice}” i „{assets}”.',
  musicEffects:
    'Syntezator generuje efekty dźwiękowe na podstawie parametrów syntezy zdefiniowanych w kodzie (Apache-2.0). Niektóre z tych parametrów uzyskano przez analizę nagrań referencyjnych, które nie są dołączane do oprogramowania. Zobacz sekcję „Sound effects analysed from recordings” w dokumencie „{assets}”.',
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
  builtOnPdf:
    'PDFium, PDF.js, pdf-lib, Tesseract i QuickJS (obsługa PDF; Tesseract rozpoznaje też tekst na obrazach);',
  builtOnCode: 'CodeMirror, marked, KaTeX i Mermaid (Code & Text);',
  builtOnMusic: 'VexFlow i tonal (Music);',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz i Mediabunny (układ, czcionki i wideo).',
  builtOn3d: 'three.js (modele i sceny 3D).',
  builtOnPictures:
    'ONNX Runtime, U²-Net (usuwanie tła obrazów) oraz MI-GAN (usuwanie obiektów i skaz; model wytrenowano na zbiorze Places2, udostępnianym przez jego autorów na potrzeby badań naukowych i edukacji);',
  builtOnUpscale:
    'Real-ESRGAN (powiększanie obrazów; autorzy wytrenowali model na zbiorach obrazów DF2K i OST, a zestaw DIV2K, wchodzący w skład DF2K, „udostępniono wyłącznie na potrzeby badań naukowych”);',
  builtOnSpeech:
    'Kokoro, CMUdict, jieba i pypinyin (synteza mowy offline; dane treningowe chińskich głosów Kokoro uzyskano na licencji od LongMaoData).',
  builtOnSpeechToText: 'Whisper, Silero VAD i OpenCC (zamiana mowy na tekst w trybie offline);',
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
    'Pliki cookie ani podobne dane nie są wysyłane do serwera. GladOffice przechowuje w przeglądarce wyłącznie dane potrzebne do działania aplikacji: ustawienia (np. język, motyw i nazwę wyświetlaną przy komentarzach), listę ostatnich plików i kopie odzyskiwania. Dane te pozostają w przeglądarce i nigdy nie są synchronizowane między urządzeniami. Znikają, gdy wyczyścisz dane tej witryny w przeglądarce. W Ustawieniach możesz wyeksportować ustawienia do pliku, w razie potrzeby wraz z dokumentami zapisanymi w przeglądarce, a następnie zaimportować je ponownie. Plik pozostaje tam, gdzie go zapiszesz, a klucze dostawców AI nigdy nie są eksportowane. Sama witryna jest statyczna. Aplikacja działa lokalnie w przeglądarce.',
  noneFonts:
    'Żadnych zewnętrznych czcionek. Wszystkie czcionki są hostowane w naszej własnej domenie; nie korzystamy z Google Fonts ani z żadnej innej usługi udostępniającej czcionki.',
  noneResources:
    'Żadnych zewnętrznych zasobów. Szablony i inne pliki są hostowane w naszej własnej domenie; nie stosujemy bezpośrednich odwołań do zasobów innych witryn ani nie osadzamy ich treści.',
  documentsHeading: 'Twoje dokumenty',
  documentsText:
    'Dokumenty, które otwierasz, tworzysz i edytujesz, nigdy nie opuszczają twojego urządzenia. Poza tym, co trafia do dostawcy AI (poniżej), są trzy wyjątki i wszystkie uruchamiasz samodzielnie. Gdy inna witryna wysyła plik do GladOffice, a ty zgodzisz się go otworzyć, przy zapisie edytowany plik wraca do tej witryny. Funkcja „Telefon jako pilot” w aplikacji na komputer wysyła slajdy i twoje notatki prelegenta do telefonu przez sieć lokalną bez szyfrowania. Gdy publikujesz witrynę, jej pliki trafiają do wybranej przez ciebie usługi (poniżej).Lista ostatnich plików i kopie chroniące niezapisane zmiany znajdują się w pamięci przeglądarki (IndexedDB). Pamięć podręczna trybu offline zawiera tylko aplikację i pliki pobrane z naszych witryn (szablony, obrazy, muzykę i czcionki oraz, po pierwszym użyciu odpowiednich funkcji, konwerter, dane do rozpoznawania tekstu, modele AI i głosy), nigdy twoje dokumenty.',
  aiHeading: 'AI',
  aiText:
    'AI jest domyślnie wyłączona. Po skonfigurowaniu własnego dostawcy AI treść trafia do niego prosto z przeglądarki tylko wtedy, gdy klikniesz „Wyślij” lub uruchomisz polecenie AI, takie jak „Przetłumacz dokument”, „Sprawdź pisownię” czy „Wygeneruj obraz”. „Przetestuj połączenie” i „Użyj tych ustawień” wysyłają krótki test. Żaden nasz serwer nie pośredniczy w transmisji, a klucze pozostają na twoim urządzeniu. Rozpoznawanie tekstu, rozpoznawanie mowy, usuwanie tła, usuwanie obiektów za pomocą AI, Inteligentne powiększanie i ulepszanie, Inteligentne odszumianie i synteza mowy nie wymagają dostawcy: działają na twoim urządzeniu, przy pierwszym użyciu pobierają modele i dane z naszej witryny, a przetwarzana treść nie opuszcza urządzenia.',
  externalHeading: 'Zewnętrzne treści w dokumentach',
  externalText:
    'Obrazy, do których dokument odsyła w innych witrynach, nie są wczytywane. GladOffice pokazuje zamiast nich symbol zastępczy lub link, więc samo otwarcie dokumentu nigdy nie powoduje połączenia z inną witryną. Treści osadzone przez ciebie w Design, Website & App i Slides, takie jak wideo lub mapa, wczytują się ze źródłowej witryny dopiero po kliknięciu Podgląd. Wyeksportowana witryna wczytuje je jak zwykle. Gdy opatrujesz podpis dokumentu znacznikiem czasu, do wskazanego serwera znakowania czasem trafia wyłącznie odcisk cyfrowy podpisu.',
  publishHeading: 'Publikowanie witryny',
  publishText:
    'Gdy klikniesz „Opublikuj”, GladOffice wysyła pliki witryny i Twój token dostępu lub dane logowania prosto z Twojego urządzenia do wybranej usługi, Cloudflare lub GitHub, i do nikogo więcej. Także gdy klikniesz „Zaloguj się” albo otwierasz lub zapisujesz artykuły opublikowanej witryny, GladOffice komunikuje się bezpośrednio z tą usługą. Poza tym nic nie jest wysyłane, dopóki nie klikniesz „Opublikuj”. Opublikowaną witrynę może otworzyć każdy, a pliki publicznego repozytorium widzą wszyscy.',
  publishToken:
    'Token ani dane logowania nigdy nie są częścią dokumentu ani kopii zapasowej ustawień. W aplikacji komputerowej są przechowywane w pęku kluczy systemu, a jeśli go nie ma, tylko do zamknięcia aplikacji; wiersz poleceń przechowuje swoje dane logowania w pliku, który możesz odczytać tylko Ty. W aplikacji internetowej, która publikuje tylko w GitHub, token pozostaje w pamięci do zamknięcia lub ponownego wczytania strony albo, jeśli zdecydujesz się go zapamiętać, jest przechowywany bez szyfrowania w tej przeglądarce do czasu wyczyszczenia danych witryny. „Zapomnij token” lub „Wyloguj się” usuwa je w dowolnej chwili.',
  publishKept:
    'Dokument pamięta, gdzie jest witryna: w przypadku Cloudflare konto, nazwę i adres, w przypadku GitHub repozytorium, gałąź i folder. W repozytorium znajdują się też wewnętrzny identyfikator dokumentu i lista plików witryny.',
  logsHeading: 'Dzienniki serwera',
  logsText:
    'Witryna składa się ze statycznych stron hostowanych w Cloudflare; nie prowadzimy własnego serwera ani nie przechowujemy dzienników dostępu. Aby dostarczać strony i blokować ataki, Cloudflare przetwarza szczegóły techniczne każdej wizyty (takie jak adres IP i dane przeglądarki, a w razie potrzeby także plik cookie związany z bezpieczeństwem) zgodnie z {cloudflarePolicy}, bez naszej kontroli. Wyłączyliśmy wszystkie opcjonalne funkcje statystyczne Cloudflare (takie jak Web Analytics i dane o wydajności przeglądarki), a nasze strony nie zawierają żadnego skryptu analitycznego; panel pokazuje wyłącznie zbiorcze liczniki wbudowane w platformę, nigdy poszczególnych odwiedzających.',
  cloudflarePolicy: 'własną polityką prywatności',
  logsOtherSites:
    'Tak samo hostujemy inne nasze witryny w domenie gladoffice.com (witryny szablonów: tmpl…; czcionek: font…; obrazów: img…; obrazy witryny ze stylami: thumb… i preview…; repozytorium pakietów aplikacji komputerowej: apt…) oraz pliki konwertera dokumentów.',
  extensionHeading: 'Rozszerzenie przeglądarki i narzędzia AI na Twoim komputerze',
  extensionText:
    'Rozszerzenie GladOffice do przeglądarki jest opcjonalne. Działa tylko w domenie gladoffice.com, prosi o dwa uprawnienia (do komunikacji z programem na Twoim komputerze i do zapisywania własnych ustawień), niczego nie zbiera ani nie wysyła do internetu. Przekazuje tylko wiadomości między stroną GladOffice a narzędziem wiersza poleceń GladOffice na Twoim komputerze. Za jego pośrednictwem narzędzie AI, które samodzielnie uruchamiasz, może odczytywać i edytować dokumenty otwarte na stronie. Połączenie zostanie nawiązane dopiero, gdy zezwolisz na nie na stronie. Strona informuje, że narzędzie jest połączone, a Ty możesz je rozłączyć w każdej chwili. Aplikacja komputerowa przyjmuje takie same połączenia, ale tylko z Twojego własnego komputera. To, co takie narzędzie przesyła dalej swojemu dostawcy AI, zależy od narzędzia i od dostawcy.',
  extensionSees:
    'Gdy raz zezwolisz takiemu narzędziu na połączenie, odczytuje ono dane bez ponownego pytania. Obejmuje to dwie listy. Otwarte karty w GladOffice: nazwa i typ każdej z nich, czy ma niezapisane zmiany, w jakich formatach można ją zapisać i co jest w niej odtwarzane. Ostatnie pliki: nazwa, typ, rozmiar i data ostatniej zmiany każdego z nich, czy oznaczono go gwiazdką i czy jest otwarty. Listy nie zawierają niczego z zawartości plików.',
  extensionOpenCheck:
    'Program na Twoim komputerze, który wskazuje plik pełną ścieżką, może bez pytania dowiedzieć się, czy ten plik jest otwarty w GladOffice i ma niezapisane zmiany. Dzięki temu nie nadpisze Twojej pracy.',
  extensionLimitedUse:
    'Wykorzystywanie informacji przez GladOffice Bridge jest zgodne z zasadami Chrome Web Store dotyczącymi danych użytkownika, w tym z wymogami ograniczonego użycia (Limited Use).',
  desktopHeading: 'Aplikacje komputerowe i mobilne, wiersz poleceń',
  desktopText:
    'Aplikacje komputerowe i mobilne oraz narzędzie wiersza poleceń nie zbierają żadnych danych. W aplikacjach AI działa tak, jak opisano powyżej, z tym że żądania są wysyłane z aplikacji, a nie z przeglądarki. Klucze, które zechcesz zapamiętać, są przechowywane w bezpiecznym magazynie systemu. Mniej więcej raz dziennie aplikacja komputerowa sprawdza, czy na GitHub, gdzie publikowane są jej wydania, pojawiła się nowsza wersja. Przesyła przy tym tylko swój numer wersji, bez innych identyfikatorów. W sekcji Aktualizacje i pamięć możesz włączyć powiadomienie przed sprawdzeniem albo całkowicie z niego zrezygnować. Narzędzie wiersza poleceń pobiera tylko obrazy, których adres mu podasz, oraz szablony, muzykę, obrazy i pliki do rozpoznawania tekstu z naszych własnych witryn, gdy wymaga ich jakieś polecenie; jego polecenie verify-site odczytuje też wskazaną przez Ciebie witrynę i listę wydań na GitHub. Jego polecenia publish i content po uruchomieniu łączą się z Cloudflare lub GitHub przy użyciu Twojego tokenu dostępu, aby opublikować witrynę albo odczytywać i zapisywać jej artykuły.',
  changesHeading: 'Zmiany',
  changesText: 'Gdy ta strona się zmienia, aktualizujemy datę na jej końcu.',
  questionsHeading: 'Sugestie i pytania',
  questionsText:
    'Sugestie i pytania możesz przesyłać w zgłoszeniach i dyskusjach w serwisie GitHub ({github}) lub e-mailem na adres {email}.',
  updated: 'Ostatnia aktualizacja: {date}',
} satisfies SiteStrings
